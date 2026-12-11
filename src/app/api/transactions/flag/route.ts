import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/transactions/flag — marca/desmarca recorrente e/ou fixa numa
 * movimentação. A marcação é salva e vira regra aprendida: as próximas
 * movimentações com a mesma descrição já chegam classificadas sozinhas.
 * Body: { id, isRecurring?: boolean, isFixed?: boolean }
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as {
      id?: string;
      isRecurring?: boolean;
      isFixed?: boolean;
    };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Movimentação não identificada.' }, { status: 400 });
    }
    if (typeof body.isRecurring !== 'boolean' && typeof body.isFixed !== 'boolean') {
      return NextResponse.json(
        { error: 'Escolha o que marcar: recorrente e/ou fixa.' },
        { status: 400 },
      );
    }
    const tx = await getFinanceProvider().flagTransaction(body.id, {
      isRecurring: body.isRecurring,
      isFixed: body.isFixed,
    });
    return NextResponse.json({ transaction: tx });
  } catch (err) {
    logApiError('[api/transactions/flag] POST falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao marcar movimentação.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

