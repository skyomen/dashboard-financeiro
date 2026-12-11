import { NextRequest, NextResponse } from 'next/server';
import { createConnectToken } from '@/lib/pluggy/client';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/pluggy/connect-token { clientUserId? }
 * Cria um connect token (válido 30 min) — o único token que o frontend pode
 * ver, usado para abrir o Pluggy Connect widget. A apiKey nunca sai do servidor.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as { clientUserId?: string } | null;
  try {
    const token = await createConnectToken(body?.clientUserId);
    return NextResponse.json(token);
  } catch (err) {
    logApiError('[api/pluggy/connect-token] POST falhou:', err);
    return NextResponse.json(
      {
        error: friendlyErrorMessage(
          err,
          'Não foi possível abrir a conexão com o banco. Tente de novo.',
        ),
      },
      { status: 500 },
    );
  }
}
