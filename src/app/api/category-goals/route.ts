import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/category-goals — metas de gasto por categoria.
 * POST — cria ou atualiza a meta da categoria. Body: { category, targetAmount }.
 * PUT — atualiza a meta existente. Body: { id, targetAmount } (404 se não existir).
 * Metas zero ou negativas devolvem 400.
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const goals = await getFinanceProvider().getCategoryGoals();
    return NextResponse.json({ goals });
  } catch (err) {
    logApiError('[api/category-goals] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar metas.') },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as { category?: string; targetAmount?: number };
    const goal = await getFinanceProvider().setCategoryGoal(
      typeof body.category === 'string' ? body.category : '',
      typeof body.targetAmount === 'number' ? body.targetAmount : NaN,
    );
    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    logApiError('[api/category-goals] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao salvar meta.') },
      { status: 400 },
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as { id?: string; targetAmount?: number };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Meta não identificada.' }, { status: 400 });
    }
    const goal = await getFinanceProvider().updateCategoryGoal(
      body.id,
      typeof body.targetAmount === 'number' ? body.targetAmount : NaN,
    );
    return NextResponse.json({ goal });
  } catch (err) {
    logApiError('[api/category-goals] PUT falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao atualizar meta.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
