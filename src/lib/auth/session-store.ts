/**
 * Núcleo das sessões por aparelho (rodada 3, entrega 4) — tipos e
 * regras puras, sem Prisma e sem Next, para serem testáveis com um
 * repositório falso. A cola com o banco/middleware de rotas fica em
 * src/lib/auth/sessions.ts.
 *
 * Modelo: o cookie carrega um `sid` aleatório forte (256 bits); o
 * banco guarda só o hash SHA-256 dele como `id` da linha em `sessions`.
 * Quem lê o banco não consegue forjar o cookie (precisaria do sid
 * original + da assinatura HMAC). Revogar = marcar `revokedAt`; a
 * próxima chamada de API daquele aparelho recebe 401 e o cliente volta
 * para o login.
 */
import { deviceLabel } from './device-label';
import { SESSION_MS } from './session';

/** Linha da tabela `sessions` (id = hash SHA-256 do sid, nunca o sid). */
export interface SessionRecord {
  id: string;
  userId: string;
  deviceLabel: string;
  userAgent: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

/**
 * Persistência das sessões. Implementações: Prisma (produção, tabela
 * `sessions`) e memória (só dev sem DATABASE_URL), em sessions.ts.
 */
export interface SessionStore {
  create(record: SessionRecord): Promise<void>;
  findById(id: string): Promise<SessionRecord | null>;
  /** Atualiza lastSeenAt só se estiver mais velho que `staleBefore`
   * (throttle de 1×/hora por sessão, sem corrida entre pedidos). */
  touch(id: string, seenAt: Date, staleBefore: Date): Promise<void>;
  /** Sessões ativas do usuário (não revogadas, não expiradas),
   * mais recentes primeiro, limitadas. */
  listActive(userId: string, now: Date, limit: number): Promise<SessionRecord[]>;
  /** Revoga uma sessão do usuário; devolve quantas foram revogadas. */
  revoke(userId: string, id: string, now: Date): Promise<number>;
  /** Revoga todas as sessões do usuário exceto `keepId` (null = todas). */
  revokeOthers(userId: string, keepId: string | null, now: Date): Promise<number>;
}

/** Hash SHA-256 (hex) do sid — é o `id` guardado no banco. */
export async function hashSid(sid: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sid));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Registro novo para um sid recém-gerado (login/setup/troca/upgrade). */
export async function newSessionRecord(
  sid: string,
  userId: string,
  userAgent: string | null | undefined,
  now: Date = new Date(),
): Promise<SessionRecord> {
  return {
    id: await hashSid(sid),
    userId,
    deviceLabel: deviceLabel(userAgent),
    userAgent: userAgent ? userAgent.slice(0, 300) : null,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_MS),
    revokedAt: null,
  };
}

export type SessionRecordVerdict = 'ok' | 'revoked' | 'expired' | 'wrong-user';

/** A sessão registrada ainda vale para este usuário, neste instante? */
export function sessionRecordVerdict(
  record: SessionRecord,
  userId: string,
  now: Date = new Date(),
): SessionRecordVerdict {
  if (record.userId !== userId) return 'wrong-user';
  if (record.revokedAt) return 'revoked';
  if (record.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'ok';
}

/** lastSeenAt só é regravado se passou mais de 1 hora (free tier). */
export const LAST_SEEN_THROTTLE_MS = 60 * 60 * 1000;

export function lastSeenIsStale(record: SessionRecord, now: Date = new Date()): boolean {
  return now.getTime() - record.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS;
}

/**
 * O erro é "tabela `sessions` ainda não existe / sem permissão" — ou
 * seja, a migração supabase/migrations/20261211_sessions.sql ainda não
 * foi aplicada (ou foi aplicada sem o GRANT)? Nesse caso o app cai
 * para o comportamento anterior (cookie assinado stateless) e a tela
 * de sessões mostra o estado honesto de "ainda não ativado" — nunca
 * 500 para o usuário e nunca lista fingida.
 *
 * Códigos: Prisma P2021 (tabela não existe), Postgres 42P01
 * (undefined_table) e 42501 (insufficient_privilege, GRANT faltando).
 */
export function isSessionsTableUnavailable(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === 'P2021' || code === '42P01' || code === '42501') return true;
  const message = typeof e?.message === 'string' ? e.message : '';
  return (
    /relation "?sessions"? does not exist/i.test(message) ||
    /table .*sessions.* does not exist/i.test(message) ||
    /permission denied for table sessions/i.test(message)
  );
}

/**
 * Store em memória — dev sem DATABASE_URL e testes. Não persiste entre
 * restarts; em produção quem vale é a tabela `sessions` (Prisma).
 */
export class MemorySessionStore implements SessionStore {
  private records = new Map<string, SessionRecord>();
  async create(record: SessionRecord): Promise<void> {
    this.records.set(record.id, { ...record });
  }
  async findById(id: string): Promise<SessionRecord | null> {
    const r = this.records.get(id);
    return r ? { ...r } : null;
  }
  async touch(id: string, seenAt: Date, staleBefore: Date): Promise<void> {
    const r = this.records.get(id);
    if (r && !r.revokedAt && r.lastSeenAt < staleBefore) r.lastSeenAt = seenAt;
  }
  async listActive(userId: string, now: Date, limit: number): Promise<SessionRecord[]> {
    return [...this.records.values()]
      .filter((r) => r.userId === userId && !r.revokedAt && r.expiresAt > now)
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  async revoke(userId: string, id: string, now: Date): Promise<number> {
    const r = this.records.get(id);
    if (!r || r.userId !== userId || r.revokedAt) return 0;
    r.revokedAt = now;
    return 1;
  }
  async revokeOthers(userId: string, keepId: string | null, now: Date): Promise<number> {
    let n = 0;
    for (const r of this.records.values()) {
      if (r.userId === userId && !r.revokedAt && r.id !== keepId) {
        r.revokedAt = now;
        n++;
      }
    }
    return n;
  }
}
