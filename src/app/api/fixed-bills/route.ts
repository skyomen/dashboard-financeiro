import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/fixed-bills?month=YYYY-MM — contas fixas + recorrentes sem valor
 * fixo, para a página de Contas. POST — cria uma conta fixa manual.
 * Body do POST: { name, amount, day, paymentMethod, cardId?, isRecurring?, detail? }
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Mês inválido.' }, { status: 400 });
  }
  try {
    const bills = await getFinanceProvider().listBills(month);
    return NextResponse.json(bills);
  } catch (err) {
    logApiError('[api/fixed-bills] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar contas fixas.') },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as {
      name?: string;
      amount?: number;
      day?: number;
      paymentMethod?: string;
      cardId?: string;
      isFixed?: boolean;
      isRecurring?: boolean;
      detail?: string;
      startMonth?: string;
      endMonth?: string | null;
    };
    const bill = await getFinanceProvider().createFixedBill({
      name: typeof body.name === 'string' ? body.name : '',
      amount: typeof body.amount === 'number' ? body.amount : NaN,
      day: typeof body.day === 'number' ? body.day : NaN,
      paymentMethod: body.paymentMethod as 'cartao' | 'pix' | 'boleto' | 'debito',
      cardId: body.cardId,
      isFixed: body.isFixed,
      isRecurring: body.isRecurring,
      detail: body.detail,
      startMonth: typeof body.startMonth === 'string' ? body.startMonth : undefined,
      endMonth:
        body.endMonth === null || typeof body.endMonth === 'string'
          ? body.endMonth
          : undefined,
    });
    return NextResponse.json({ bill }, { status: 201 });
  } catch (err) {
    logApiError('[api/fixed-bills] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao criar conta fixa.') },
      { status: 400 },
    );
  }
}
