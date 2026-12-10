import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';

/**
 * GET /api/fixed-bills?month=YYYY-MM — contas fixas + recorrentes sem valor
 * fixo, para a página de Contas. POST — cria uma conta fixa manual.
 * Body do POST: { name, amount, day, paymentMethod, cardId?, isRecurring?, detail? }
 */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Parâmetro month inválido. Use YYYY-MM.' }, { status: 400 });
  }
  try {
    const bills = await getFinanceProvider().listBills(month);
    return NextResponse.json(bills);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao carregar contas fixas.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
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
    });
    return NextResponse.json({ bill }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao criar conta fixa.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
