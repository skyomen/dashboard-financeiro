import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { Card } from '@/lib/types';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/cards — cria um cartão manual. Body: { name, last4, limit,
 * closeDay, dueDay, gradient ('nubank' | 'btg' | 'xp' | 'itau' |
 * 'default'), variant? }. Limite zero ou negativo e dias fora de 1–31
 * devolvem 400. (PATCH /api/cards/[id] continua cuidando das edições.)
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


/**
 * GET /api/cards — lista os cartões do usuário (ordem do repositório).
 * A tela de Cartões v2 lê daqui; faturas/consumo do mês vêm de
 * GET /api/dashboard (summary.cards).
 */
export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const cards = await getFinanceProvider().getCards();
    return NextResponse.json({ cards });
  } catch (err) {
    logApiError('[api/cards] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao listar cartões.') },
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
      last4?: string;
      limit?: number;
      closeDay?: number;
      dueDay?: number;
      gradient?: string;
      variant?: string;
    };
    const card = await getFinanceProvider().createCard({
      name: typeof body.name === 'string' ? body.name : '',
      last4: typeof body.last4 === 'string' ? body.last4 : '',
      limit: typeof body.limit === 'number' ? body.limit : NaN,
      closeDay: typeof body.closeDay === 'number' ? body.closeDay : NaN,
      dueDay: typeof body.dueDay === 'number' ? body.dueDay : NaN,
      gradient: body.gradient as Card['gradient'],
      variant: typeof body.variant === 'string' ? body.variant : undefined,
    });
    return NextResponse.json({ card }, { status: 201 });
  } catch (err) {
    logApiError('[api/cards] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao criar cartão.') },
      { status: 400 },
    );
  }
}
