import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';

/**
 * GET /api/category-goals — metas de gasto por categoria.
 * POST — cria ou atualiza a meta da categoria. Body: { category, targetAmount }.
 * PUT — atualiza a meta existente. Body: { id, targetAmount } (404 se não existir).
 * Metas zero ou negativas devolvem 400.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const goals = await getFinanceProvider().getCategoryGoals();
    return NextResponse.json({ goals });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao carregar metas.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { category?: string; targetAmount?: number };
    const goal = await getFinanceProvider().setCategoryGoal(
      typeof body.category === 'string' ? body.category : '',
      typeof body.targetAmount === 'number' ? body.targetAmount : NaN,
    );
    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao salvar meta.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { id?: string; targetAmount?: number };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Informe o id da meta.' }, { status: 400 });
    }
    const goal = await getFinanceProvider().updateCategoryGoal(
      body.id,
      typeof body.targetAmount === 'number' ? body.targetAmount : NaN,
    );
    return NextResponse.json({ goal });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao atualizar meta.';
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
