import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/recurrence/suggestions — resolve uma sugestão de recorrência.
 * Body: { id, action: 'confirm' | 'dismiss', kind?: 'fixed' | 'recurring' }
 * - confirm + kind 'fixed': vira regra (recorrente + fixa) e cria a conta
 *   fixa, se ainda não existir uma com o mesmo nome.
 * - confirm + kind 'recurring' (ou sem kind): só vira regra de recorrente.
 * - dismiss: a sugestão não volta a aparecer.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as {
      id?: string;
      action?: string;
      kind?: string;
    };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Sugestão não identificada.' }, { status: 400 });
    }
    if (body.action !== 'confirm' && body.action !== 'dismiss') {
      return NextResponse.json(
        { error: 'Ação inválida.' },
        { status: 400 },
      );
    }
    if (body.action === 'confirm' && body.kind !== undefined && body.kind !== 'fixed' && body.kind !== 'recurring') {
      return NextResponse.json(
        { error: 'Tipo inválido.' },
        { status: 400 },
      );
    }
    const result = await getFinanceProvider().resolveSuggestion(
      body.id,
      body.action,
      body.kind as 'fixed' | 'recurring' | undefined,
    );
    return NextResponse.json(result);
  } catch (err) {
    logApiError('[api/recurrence/suggestions] POST falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao resolver sugestão.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

