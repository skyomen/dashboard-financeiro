import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { timingHeaders, timingStart } from '@/lib/server-timing';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/transactions?month=YYYY-MM
 * Movimentações do mês (com flags de recorrente/fixa aplicadas) + sugestões
 * de recorrência detectadas por padrão nos últimos 6 meses.
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const start = timingStart();
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Mês inválido.' }, { status: 400 });
  }
  try {
    const provider = getFinanceProvider();
    const [transactions, suggestions] = await Promise.all([
      provider.getTransactions(month),
      provider.getRecurrenceSuggestions(month),
    ]);
    return NextResponse.json({ transactions, suggestions }, { headers: timingHeaders('GET /api/transactions', start) });
  } catch (err) {
    logApiError('[api/transactions] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar movimentações.') },
      { status: 500 },
    );
  }
}

/**
 * POST /api/transactions — cria um lançamento manual (receita ou despesa).
 * Body: { description, amount, date (AAAA-MM-DD), category, type
 * ('DEBIT' | 'CREDIT'), cardId?, channel? ('cartao' | 'pix' | 'boleto' |
 * 'debito'), accountLabel?, isRecurring?, isFixed? }. Valores zero ou
 * negativos e campos obrigatórios ausentes devolvem 400. O lançamento é
 * uma Transaction real (não cria override).
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const start = timingStart();
  try {
    const body = (await req.json()) as {
      description?: string;
      amount?: number;
      date?: string;
      category?: string;
      type?: string;
      cardId?: string;
      channel?: string;
      accountLabel?: string;
      isRecurring?: boolean;
      isFixed?: boolean;
    };
    const transaction = await getFinanceProvider().createTransaction({
      description: typeof body.description === 'string' ? body.description : '',
      amount: typeof body.amount === 'number' ? body.amount : NaN,
      date: typeof body.date === 'string' ? body.date : '',
      category: typeof body.category === 'string' ? body.category : '',
      // Valores crus: a validação (tipo inválido, campos ausentes) é do
      // provedor e devolve 400 com a mensagem.
      type: body.type as 'DEBIT' | 'CREDIT',
      cardId: typeof body.cardId === 'string' ? body.cardId : undefined,
      channel: body.channel as 'cartao' | 'pix' | 'boleto' | 'debito' | undefined,
      accountLabel: typeof body.accountLabel === 'string' ? body.accountLabel : undefined,
      isRecurring: typeof body.isRecurring === 'boolean' ? body.isRecurring : undefined,
      isFixed: typeof body.isFixed === 'boolean' ? body.isFixed : undefined,
    });
    return NextResponse.json({ transaction }, { status: 201, headers: timingHeaders('POST /api/transactions', start) });
  } catch (err) {
    logApiError('[api/transactions] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao criar movimentação.') },
      { status: 400 },
    );
  }
}
