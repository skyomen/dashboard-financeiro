import { NextRequest, NextResponse } from 'next/server';
import { createConnectToken } from '@/lib/pluggy/client';

/**
 * POST /api/pluggy/connect-token { clientUserId? }
 * Cria um connect token (válido 30 min) — o único token que o frontend pode
 * ver, usado para abrir o Pluggy Connect widget. A apiKey nunca sai do servidor.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { clientUserId?: string } | null;
  try {
    const token = await createConnectToken(body?.clientUserId);
    return NextResponse.json(token);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao criar connect token.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
