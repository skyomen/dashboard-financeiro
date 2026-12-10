import { NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';

/**
 * GET /api/accounts — saldos persistidos das contas (banco), em BRL.
 * Lê a tabela `accounts`, alimentada pelo sync da Pluggy — nunca chama a
 * API da Pluggy ao vivo. Sem contas, devolve { accounts: [] } (estado
 * vazio honesto, nunca saldo inventado).
 *
 * Decisão do usuário (2026-12-10, item 4 da finalização): contas em dólar
 * não são exibidas nem entram em nenhum total ou lista — a rota já as
 * exclui aqui, sem conversão (não há taxa de câmbio no app).
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const accounts = await getFinanceProvider().getAccounts();
    // Só BRL: contas em USD ficam fora da resposta (decisão do usuário,
    // 2026-12-10, item 4) — nenhum total ou lista as vê.
    const brlOnly = accounts.filter((a) => (a.currencyCode || 'BRL') === 'BRL');
    return NextResponse.json({ accounts: brlOnly });
  } catch (err) {
    logApiError('[api/accounts] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar contas.') },
      { status: 500 },
    );
  }
}
