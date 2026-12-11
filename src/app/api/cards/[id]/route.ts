import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * PATCH /api/cards/[id] — edita o ciclo do cartão: dia de fechamento
 * (closeDay) e/ou dia de vencimento (dueDay), de 1 a 31. A mudança vale
 * para as próximas faturas (o ciclo é recalculado a partir dos novos dias)
 * e persiste no repositório em memória.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const patch: Partial<{ closeDay: number; dueDay: number }> = {};
    if (typeof body.closeDay === 'number') patch.closeDay = body.closeDay;
    if (typeof body.dueDay === 'number') patch.dueDay = body.dueDay;
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nada para alterar.' }, { status: 400 });
    }
    const card = await getFinanceProvider().updateCard(params.id, patch);
    return NextResponse.json({ card });
  } catch (err) {
    logApiError('[api/cards] PATCH falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao editar cartão.');
    const status = message.includes('não encontrado') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

