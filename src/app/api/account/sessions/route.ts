import { NextRequest, NextResponse } from 'next/server';
import {
  listSessions,
  requireSession,
  revokeOtherSessions,
  revokeSession,
} from '@/lib/auth/sessions';
import { logApiError } from '@/lib/friendly-error';

/**
 * Sessões por aparelho (rodada 3, entrega 4) — tela Segurança.
 *
 * GET /api/account/sessions — lista real de onde o app está acessado
 * (aparelho atual marcado, último acesso), limite 20, só ativas. Com
 * `upgrade`: token legado ganha registro aqui também, então o aparelho
 * atual aparece na lista. Antes da migração
 * supabase/migrations/20261211_sessions.sql: `{ enabled: false,
 * sessions: [] }` — a tela mostra que o registro por aparelho ainda
 * será ativado; nenhuma lista fingida.
 *
 * POST /api/account/sessions { sessionId } — desconecta aquele
 * aparelho (revoga; ele volta para o login na próxima chamada).
 * POST /api/account/sessions { others: true } — desconecta todos os
 * outros aparelhos, mantendo este. O aparelho atual não se desconecta
 * por aqui (para sair dele, "Sair" no Perfil).
 *
 * Protegida pelo middleware + requireSession (revogado nem lista).
 * O `id` exposto é o hash do sid — não serve para forjar cookie.
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req, { upgrade: true });
  if (!auth.ok) return auth.response;
  try {
    const { enabled, sessions } = await listSessions(auth.userId);
    const res = NextResponse.json({
      enabled,
      sessions: sessions.map((s) => ({
        id: s.id,
        deviceLabel: s.deviceLabel,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        current: auth.sessionId !== null && s.id === auth.sessionId,
      })),
    });
    if (auth.rotatedCookie) res.headers.set('Set-Cookie', auth.rotatedCookie);
    return res;
  } catch (err) {
    logApiError('[api/account/sessions] GET falhou:', err);
    return NextResponse.json(
      { error: 'Não foi possível carregar os aparelhos conectados.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSession(req, { upgrade: true });
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    sessionId?: string;
    others?: boolean;
  } | null;

  try {
    if (body?.others) {
      const { enabled, revoked } = await revokeOtherSessions(auth.userId, auth.sessionId);
      const res = NextResponse.json({ ok: true, enabled, revoked });
      if (auth.rotatedCookie) res.headers.set('Set-Cookie', auth.rotatedCookie);
      return res;
    }

    const sessionId = (body?.sessionId ?? '').trim();
    if (!sessionId) {
      return NextResponse.json(
        { error: 'Não foi possível identificar o aparelho para desconectar.' },
        { status: 400 },
      );
    }
    if (auth.sessionId !== null && sessionId === auth.sessionId) {
      return NextResponse.json(
        { error: 'Este é o aparelho atual. Para sair dele, use “Sair” no Perfil.' },
        { status: 400 },
      );
    }
    const { enabled, revoked } = await revokeSession(auth.userId, sessionId);
    if (enabled && revoked === 0) {
      return NextResponse.json(
        { error: 'Aparelho não encontrado. Ele já pode ter sido desconectado.' },
        { status: 404 },
      );
    }
    const res = NextResponse.json({ ok: true, enabled, revoked });
    if (auth.rotatedCookie) res.headers.set('Set-Cookie', auth.rotatedCookie);
    return res;
  } catch (err) {
    logApiError('[api/account/sessions] POST falhou:', err);
    return NextResponse.json(
      { error: 'Não foi possível desconectar o aparelho. Tente de novo.' },
      { status: 500 },
    );
  }
}
