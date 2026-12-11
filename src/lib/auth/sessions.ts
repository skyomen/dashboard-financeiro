/**
 * Sessões por aparelho — cola com o banco e com as rotas (rodada 3,
 * entrega 4). Server-only: importa Prisma e NextResponse; NUNCA
 * importar do middleware (edge, sem Prisma) nem de componente cliente.
 *
 * Como funciona:
 * - Login/setup/troca de senha geram um `sid` aleatório forte, gravam
 *   o registro em `sessions` (id = hash SHA-256 do sid) e emitem o
 *   cookie assinado com {exp, uid, sid}.
 * - `requireSession(req)` é chamado no início de TODA rota /api de
 *   dados/ação (auditoria no plano §8.6; exceções: login, setup,
 *   setup-status e o webhook, que tem segredo próprio). Ele confere
 *   assinatura/expiração E o registro: revogado/expirado/de outro
 *   usuário → 401 amigável, e o cliente volta para o login. É uma
 *   consulta indexada por pedido; `lastSeenAt` só regrava 1×/hora.
 * - Token legado sem sid (ou com sid ainda sem registro, emitido antes
 *   da migração): aceito como antes; no bootstrap (upgrade: true) ele
 *   ganha registro e, se não tinha sid, cookie rotacionado — sem
 *   precisar entrar de novo. Nas outras rotas ele só é aceito (o
 *   bootstrap do shell sempre vem primeiro e faz o upgrade).
 * - ANTES da migração supabase/migrations/20261211_sessions.sql ser
 *   aplicada no Supabase: a tabela não existe, o erro é capturado e o
 *   app cai para o cookie stateless de antes — login continua
 *   funcionando, nenhum 500, e a tela de sessões mostra o estado
 *   honesto de "ainda não ativado" (enabled: false), sem lista fingida.
 *   O estado "tabela ausente" fica em cache por 60s por instância para
 *   não martelar o banco com erro a cada pedido; depois de aplicada a
 *   migração, as sessões reais ativam sozinhas em até ~1 minuto.
 * - Sem DATABASE_URL (dev local): registros em memória do processo —
 *   o fluxo inteiro funciona localmente, sem persistir entre restarts.
 *
 * Erros: mensagem amigável pt-BR sempre; detalhe técnico só no log do
 * servidor. Senha/hash/sid nunca são logados.
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { logApiError } from '@/lib/friendly-error';
import {
  COOKIE_NAME,
  createSessionToken,
  generateSid,
  parseSessionToken,
  sessionCookie,
} from './session';
import {
  hashSid,
  isSessionsTableUnavailable,
  lastSeenIsStale,
  MemorySessionStore,
  LAST_SEEN_THROTTLE_MS,
  newSessionRecord,
  sessionRecordVerdict,
  type SessionRecord,
  type SessionStore,
} from './session-store';

export type { SessionRecord } from './session-store';

/* ── Implementações do SessionStore ────────────────────────────────── */

const SESSION_SELECT = {
  id: true,
  userId: true,
  deviceLabel: true,
  userAgent: true,
  createdAt: true,
  lastSeenAt: true,
  expiresAt: true,
  revokedAt: true,
} as const;

const prismaStore: SessionStore = {
  async create(record) {
    await prisma.session.create({ data: record, select: { id: true } });
  },
  async findById(id) {
    return prisma.session.findUnique({ where: { id }, select: SESSION_SELECT });
  },
  async touch(id, seenAt, staleBefore) {
    await prisma.session.updateMany({
      where: { id, revokedAt: null, lastSeenAt: { lt: staleBefore } },
      data: { lastSeenAt: seenAt },
    });
  },
  async listActive(userId, now, limit) {
    return prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastSeenAt: 'desc' },
      take: limit,
      select: SESSION_SELECT,
    });
  },
  async revoke(userId, id, now) {
    const res = await prisma.session.updateMany({
      where: { userId, id, revokedAt: null },
      data: { revokedAt: now },
    });
    return res.count;
  },
  async revokeOthers(userId, keepId, now) {
    const res = await prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(keepId ? { id: { not: keepId } } : {}),
      },
      data: { revokedAt: now },
    });
    return res.count;
  },
};

let memoryStore: MemorySessionStore | null = null;
function getStore(): SessionStore {
  if (process.env.DATABASE_URL) return prismaStore;
  if (!memoryStore) memoryStore = new MemorySessionStore();
  return memoryStore;
}

/* ── Tabela ainda não aplicada: fallback honesto, sem martelar ─────── */

const UNAVAILABLE_CACHE_MS = 60 * 1000;
let unavailableUntil = 0;
let unavailableLogged = false;

function sessionsKnownUnavailable(): boolean {
  return Date.now() < unavailableUntil;
}

function markSessionsUnavailable(err: unknown): void {
  unavailableUntil = Date.now() + UNAVAILABLE_CACHE_MS;
  if (!unavailableLogged) {
    unavailableLogged = true;
    // Uma vez por instância: a migração de sessões ainda não foi
    // aplicada (ou falta o GRANT). O app segue no cookie stateless.
    logApiError('[auth/sessions] tabela sessions indisponível (migração pendente?):', err);
  }
}

function markSessionsAvailable(): void {
  unavailableUntil = 0;
  unavailableLogged = false;
}

/**
 * Roda uma operação na tabela tratando "tabela ausente/sem permissão"
 * como { available: false } em vez de exceção. Qualquer outro erro
 * (banco fora do ar, pool) continua exceção para quem chamou decidir.
 */
async function withStore<T>(
  fn: (store: SessionStore) => Promise<T>,
): Promise<{ available: true; value: T } | { available: false }> {
  if (sessionsKnownUnavailable()) return { available: false };
  try {
    const value = await fn(getStore());
    markSessionsAvailable();
    return { available: true, value };
  } catch (err) {
    if (isSessionsTableUnavailable(err)) {
      markSessionsUnavailable(err);
      return { available: false };
    }
    throw err;
  }
}

/* ── Emitir sessão (login / setup / troca de senha / upgrade) ──────── */

export interface IssuedSession {
  /** Valor do header Set-Cookie já pronto. */
  cookie: string;
  /** id do registro (hash do sid); null quando a tabela não existe. */
  sessionId: string | null;
  /** false = migração ainda não aplicada; cookie vale stateless. */
  enabled: boolean;
}

/**
 * Gera sid novo, tenta gravar o registro e devolve o cookie assinado.
 * Se a tabela ainda não existe (ou a gravação falha), o cookie sai
 * mesmo assim com o sid — no primeiro bootstrap depois da migração o
 * registro é criado (upgrade) e nada se perde. Login nunca quebra por
 * causa do registro de sessão.
 */
export async function issueSession(userId: string, req: NextRequest): Promise<IssuedSession> {
  const sid = generateSid();
  const record = await newSessionRecord(sid, userId, req.headers.get('user-agent'));
  let enabled = false;
  try {
    const res = await withStore((store) => store.create(record));
    enabled = res.available;
  } catch (err) {
    logApiError('[auth/sessions] gravar registro de sessão falhou:', err);
  }
  const token = await createSessionToken(userId, sid);
  return { cookie: sessionCookie(token), sessionId: enabled ? record.id : null, enabled };
}

/* ── requireSession: a guarda das rotas /api ───────────────────────── */

export type RequireSessionResult =
  | {
      ok: true;
      userId: string;
      /** id do registro desta sessão (hash); null = legado/stateless. */
      sessionId: string | null;
      /** false = tabela ainda não aplicada (fallback stateless). */
      enabled: boolean;
      /** Set-Cookie de rotação (upgrade de token legado), se houve. */
      rotatedCookie: string | null;
    }
  | { ok: false; response: NextResponse };

function unauthorized(message: string): RequireSessionResult {
  return { ok: false, response: NextResponse.json({ error: message }, { status: 401 }) };
}

/**
 * Confere a sessão do pedido: assinatura/expiração do cookie E, quando
 * a tabela existe, o registro por aparelho (revogado não passa).
 *
 * `upgrade: true` (bootstrap e lista de sessões): token legado sem sid
 * ou sem registro ganha registro agora (+ cookie rotacionado quando o
 * sid é novo) — a rota deve anexar `rotatedCookie` à resposta.
 */
export async function requireSession(
  req: NextRequest,
  opts?: { upgrade?: boolean },
): Promise<RequireSessionResult> {
  const payload = await parseSessionToken(req.cookies.get(COOKIE_NAME)?.value);
  if (!payload) return unauthorized('Sua sessão expirou. Entre novamente.');
  const { userId, sid } = payload;

  let record: SessionRecord | null = null;
  if (sid) {
    try {
      const res = await withStore(async (store) => store.findById(await hashSid(sid)));
      if (!res.available) {
        // Migração pendente: vale o cookie assinado, como antes.
        return { ok: true, userId, sessionId: null, enabled: false, rotatedCookie: null };
      }
      record = res.value;
    } catch (err) {
      logApiError('[auth/sessions] conferir sessão falhou:', err);
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Não foi possível confirmar sua sessão agora. Tente de novo.' },
          { status: 503 },
        ),
      };
    }
  } else if (sessionsKnownUnavailable()) {
    return { ok: true, userId, sessionId: null, enabled: false, rotatedCookie: null };
  }

  if (record) {
    const verdict = sessionRecordVerdict(record, userId);
    if (verdict === 'revoked' || verdict === 'wrong-user') {
      return unauthorized('Sua sessão foi encerrada neste aparelho. Entre novamente.');
    }
    if (verdict === 'expired') {
      return unauthorized('Sua sessão expirou. Entre novamente.');
    }
    // Último acesso: no máximo 1 escrita por hora por sessão, e uma
    // falha aqui nunca derruba o pedido.
    if (lastSeenIsStale(record)) {
      const now = new Date();
      try {
        await withStore((store) =>
          store.touch(record!.id, now, new Date(now.getTime() - LAST_SEEN_THROTTLE_MS)),
        );
      } catch (err) {
        logApiError('[auth/sessions] atualizar último acesso falhou:', err);
      }
    }
    return { ok: true, userId, sessionId: record.id, enabled: true, rotatedCookie: null };
  }

  // Sem registro: token legado (sem sid) ou emitido antes da migração
  // (com sid, mas a gravação não aconteceu). Assinatura válida prova
  // que houve login — aceita; com upgrade, registra agora.
  if (!opts?.upgrade) {
    // enabled aqui é "não sabemos sem consultar"; quem precisa saber
    // (tela de sessões) chama com upgrade. Para as rotas de dados,
    // basta aceitar como antes.
    return { ok: true, userId, sessionId: null, enabled: true, rotatedCookie: null };
  }
  try {
    const effectiveSid = sid ?? generateSid();
    const fresh = await newSessionRecord(effectiveSid, userId, req.headers.get('user-agent'));
    const res = await withStore((store) => store.create(fresh));
    if (!res.available) {
      return { ok: true, userId, sessionId: null, enabled: false, rotatedCookie: null };
    }
    const rotatedCookie = sid
      ? null
      : sessionCookie(await createSessionToken(userId, effectiveSid));
    return { ok: true, userId, sessionId: fresh.id, enabled: true, rotatedCookie };
  } catch (err) {
    // Upgrade é best-effort: se a gravação falhar (ex.: corrida com
    // outro pedido criando o mesmo registro), o pedido segue válido.
    logApiError('[auth/sessions] upgrade de sessão legada falhou:', err);
    return { ok: true, userId, sessionId: null, enabled: true, rotatedCookie: null };
  }
}

/* ── Lista / desconectar (tela Segurança) ──────────────────────────── */

export interface SessionListResult {
  /** false = migração ainda não aplicada; nenhuma lista é fingida. */
  enabled: boolean;
  sessions: SessionRecord[];
}

/** Sessões ativas do usuário (limite 20, recentes primeiro). */
export async function listSessions(userId: string): Promise<SessionListResult> {
  const res = await withStore((store) => store.listActive(userId, new Date(), 20));
  if (!res.available) return { enabled: false, sessions: [] };
  return { enabled: true, sessions: res.value };
}

/** Revoga uma sessão específica do usuário. */
export async function revokeSession(
  userId: string,
  sessionId: string,
): Promise<{ enabled: boolean; revoked: number }> {
  const res = await withStore((store) => store.revoke(userId, sessionId, new Date()));
  if (!res.available) return { enabled: false, revoked: 0 };
  return { enabled: true, revoked: res.value };
}

/** Revoga todas as sessões do usuário exceto `keepSessionId`. */
export async function revokeOtherSessions(
  userId: string,
  keepSessionId: string | null,
): Promise<{ enabled: boolean; revoked: number }> {
  const res = await withStore((store) => store.revokeOthers(userId, keepSessionId, new Date()));
  if (!res.available) return { enabled: false, revoked: 0 };
  return { enabled: true, revoked: res.value };
}

/**
 * Revoga a sessão do cookie atual (logout). Best-effort: sair nunca
 * pode falhar por causa do registro — o cookie é limpo de qualquer
 * jeito por quem chamou.
 */
export async function revokeCurrentSession(req: NextRequest): Promise<void> {
  try {
    const payload = await parseSessionToken(req.cookies.get(COOKIE_NAME)?.value);
    if (!payload?.sid) return;
    const id = await hashSid(payload.sid);
    await withStore((store) => store.revoke(payload.userId, id, new Date()));
  } catch (err) {
    logApiError('[auth/sessions] revogar sessão no logout falhou:', err);
  }
}
