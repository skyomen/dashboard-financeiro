import { NextRequest, NextResponse } from 'next/server';
import { createConnectToken, fetchMeuPluggyConnectorId } from '@/lib/pluggy/client';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/pluggy/connect-token { clientUserId? }
 * Cria um connect token (válido 30 min) — o único token que o frontend pode
 * ver, usado para abrir o Pluggy Connect widget. A apiKey nunca sai do servidor.
 *
 * Tarefa 10: junto vai `selectedConnectorId` (quando descoberto) — o id
 * do conector MeuPluggy, para o widget pular a lista de instituições e
 * cair direto nele (único caminho do plano gratuito). A descoberta é
 * no servidor (env ou lista de conectores da API, com cache); sem ela,
 * o campo não vai e o widget abre na seleção normal. O id do conector
 * não é segredo: é o mesmo que a lista pública de instituições mostra.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as { clientUserId?: string } | null;
  try {
    const [token, selectedConnectorId] = await Promise.all([
      createConnectToken(body?.clientUserId),
      fetchMeuPluggyConnectorId(),
    ]);
    return NextResponse.json({
      ...token,
      ...(selectedConnectorId !== undefined ? { selectedConnectorId } : {}),
    });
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
