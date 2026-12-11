import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { PaymentMethod } from '@/lib/types';
import { requireSession } from '@/lib/auth/sessions';

/**
 * PATCH /api/transactions/[id] — edita um lançamento (descrição, valor,
 * data, categoria, cartão/conta, tipo e marcadores recorrente/fixa). A
 * edição é salva no repositório em memória e passa a valer em todo o app,
 * inclusive nas faturas do ciclo, que derivam das movimentações. Se a data
 * mudar de mês, o lançamento move de mês. O id é o id estável da
 * movimentação (ex.: tx:2026-12:tim-controle).
 */
export const dynamic = 'force-dynamic';

type TxPatch = Parameters<
  ReturnType<typeof getFinanceProvider>['updateTransaction']
>[1];

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const id = decodeURIComponent(params.id);
  if (!id) return NextResponse.json({ error: 'Movimentação não identificada.' }, { status: 400 });
  try {
    const body = (await req.json()) as {
      description?: string;
      amount?: number;
      date?: string;
      category?: string;
      cardId?: string | null;
      channel?: string;
      accountLabel?: string | null;
      type?: string;
      isRecurring?: boolean;
      isFixed?: boolean;
    };
    const patch: TxPatch = {};
    if (typeof body.description === 'string') patch.description = body.description;
    if (typeof body.amount === 'number') patch.amount = body.amount;
    if (typeof body.date === 'string') patch.date = body.date;
    if (typeof body.category === 'string') patch.category = body.category;
    if (typeof body.cardId === 'string' && body.cardId) patch.cardId = body.cardId;
    if (typeof body.channel === 'string') patch.channel = body.channel as PaymentMethod;
    if (typeof body.accountLabel === 'string') patch.accountLabel = body.accountLabel;
    if (body.type === 'DEBIT' || body.type === 'CREDIT') patch.type = body.type;
    if (typeof body.isRecurring === 'boolean') patch.isRecurring = body.isRecurring;
    if (typeof body.isFixed === 'boolean') patch.isFixed = body.isFixed;
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nada para atualizar.' }, { status: 400 });
    }
    const transaction = await getFinanceProvider().updateTransaction(id, patch);
    return NextResponse.json({ transaction });
  } catch (err) {
    logApiError('[api/transactions] PATCH falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao editar movimentação.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
