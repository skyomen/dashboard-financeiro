import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';

/**
 * POST /api/transactions/flag — marca/desmarca recorrente e/ou fixa numa
 * movimentação. A marcação é salva e vira regra aprendida: as próximas
 * movimentações com a mesma descrição já chegam classificadas sozinhas.
 * Body: { id, isRecurring?: boolean, isFixed?: boolean }
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      id?: string;
      isRecurring?: boolean;
      isFixed?: boolean;
    };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Informe o id da movimentação.' }, { status: 400 });
    }
    if (typeof body.isRecurring !== 'boolean' && typeof body.isFixed !== 'boolean') {
      return NextResponse.json(
        { error: 'Informe isRecurring e/ou isFixed (true ou false).' },
        { status: 400 },
      );
    }
    const tx = await getFinanceProvider().flagTransaction(body.id, {
      isRecurring: body.isRecurring,
      isFixed: body.isFixed,
    });
    return NextResponse.json({ transaction: tx });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao marcar movimentação.';
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
