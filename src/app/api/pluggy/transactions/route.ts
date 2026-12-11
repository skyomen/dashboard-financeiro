import { NextRequest, NextResponse } from 'next/server';
import { listTransactions } from '@/lib/pluggy/client';
import { mapPluggyTransaction } from '@/lib/pluggy/mapper';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/pluggy/transactions?itemId=&accountId=&from=YYYY-MM-DD&to=YYYY-MM-DD
 * Devolve as transações já mapeadas para o tipo Transaction do app
 * (com installmentNumber/totalInstallments/billForecastDate quando houver).
 */
export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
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
    logApiError('[api/pluggy/transactions] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Falha ao listar transações.') },
      { status: 500 },
    );
  }
}
