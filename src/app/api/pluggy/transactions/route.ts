import { NextRequest, NextResponse } from 'next/server';
import { listTransactions } from '@/lib/pluggy/client';
import { mapPluggyTransaction } from '@/lib/pluggy/mapper';

/**
 * GET /api/pluggy/transactions?itemId=&accountId=&from=YYYY-MM-DD&to=YYYY-MM-DD
 * Devolve as transações já mapeadas para o tipo Transaction do app
 * (com installmentNumber/totalInstallments/billForecastDate quando houver).
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  try {
    const raw = await listTransactions({
      itemId: p.get('itemId') ?? undefined,
      accountId: p.get('accountId') ?? undefined,
      from: p.get('from') ?? undefined,
      to: p.get('to') ?? undefined,
    });
    const results = raw.map((t) => mapPluggyTransaction(t, p.get('accountId') ?? undefined));
    return NextResponse.json({ results });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao listar transações.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
