import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { PaymentMethod } from '@/lib/types';
import { requireSession } from '@/lib/auth/sessions';

/**
 * PUT /api/fixed-bills/[id] — edita uma conta fixa (nome, valor, dia, forma
 * de pagamento, recorrente). DELETE — exclui a conta (contas do modelo são
 * marcadas como excluídas e não voltam a aparecer).
 */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const patch: Partial<{
      name: string;
      amount: number;
      day: number;
      detail: string;
      paymentMethod: PaymentMethod;
      cardId?: string;
      isRecurring: boolean;
      isFixed: boolean;
    }> = {};
    if (typeof body.name === 'string') patch.name = body.name;
    if (typeof body.amount === 'number') patch.amount = body.amount;
    if (typeof body.day === 'number') patch.day = body.day;
    if (typeof body.detail === 'string') patch.detail = body.detail;
    if (typeof body.paymentMethod === 'string') patch.paymentMethod = body.paymentMethod as PaymentMethod;
    if (body.cardId === undefined || typeof body.cardId === 'string') patch.cardId = body.cardId;
    if (typeof body.isRecurring === 'boolean') patch.isRecurring = body.isRecurring;
    if (typeof body.isFixed === 'boolean') patch.isFixed = body.isFixed;
    const bill = await getFinanceProvider().updateFixedBill(params.id, patch);
    return NextResponse.json({ bill });
  } catch (err) {
    logApiError('[api/fixed-bills] PUT falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao editar conta fixa.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    await getFinanceProvider().deleteFixedBill(params.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError('[api/fixed-bills] DELETE falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao excluir conta fixa.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
