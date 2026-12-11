import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/auth/session';
import { revokeCurrentSession } from '@/lib/auth/sessions';

/**
 * POST /api/auth/logout — encerra a sessão deste aparelho: revoga o
 * registro em `sessions` (entrega 4, best-effort) e limpa o cookie.
 * Fora do middleware de propósito: sair tem que funcionar mesmo com a
 * sessão já revogada/expirada.
 */
export async function POST(req: NextRequest) {
  await revokeCurrentSession(req);
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', clearSessionCookie());
  return res;
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

