import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import type { Card } from '@/lib/types';

/**
 * POST /api/cards — cria um cartão manual. Body: { name, last4, limit,
 * closeDay, dueDay, gradient ('nubank' | 'btg' | 'xp' | 'itau' |
 * 'default'), variant? }. Limite zero ou negativo e dias fora de 1–31
 * devolvem 400. (PATCH /api/cards/[id] continua cuidando das edições.)
 */
export const dynamic = 'force-dynamic';

/**
 * GET /api/cards — lista os cartões do usuário (ordem do repositório).
 * A tela de Cartões v2 lê daqui; faturas/consumo do mês vêm de
 * GET /api/dashboard (summary.cards).
 */
export async function GET() {
  try {
    const cards = await getFinanceProvider().getCards();
    return NextResponse.json({ cards });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao listar cartões.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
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
    const message = err instanceof Error ? err.message : 'Erro ao criar cartão.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
