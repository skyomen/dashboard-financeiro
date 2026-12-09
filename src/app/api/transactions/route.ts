import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';

/**
 * GET /api/transactions?month=YYYY-MM
 * Movimentações do mês (com flags de recorrente/fixa aplicadas) + sugestões
 * de recorrência detectadas por padrão nos últimos 6 meses.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Parâmetro month inválido. Use YYYY-MM.' }, { status: 400 });
  }
  try {
    const provider = getFinanceProvider();
    const [transactions, suggestions] = await Promise.all([
      provider.getTransactions(month),
      provider.getRecurrenceSuggestions(month),
    ]);
    return NextResponse.json({ transactions, suggestions });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao carregar movimentações.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
