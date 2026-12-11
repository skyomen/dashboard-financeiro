import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/transactions/categorize — revisão da fila de categorização
 * (tarefa 7). Body: { id, category } com uma categoria PADRÃO do app.
 * Salva a escolha (override, vence sync), aprende a regra
 * descrição→categoria quando a descrição não é genérica e aplica aos
 * outros pendentes com a mesma descrição. Classificar lançamento
 * importado é permitido — não altera valor/data do banco.
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as { id?: string; category?: string };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Movimentação não identificada.' }, { status: 400 });
    }
    if (typeof body.category !== 'string' || !body.category.trim()) {
      return NextResponse.json({ error: 'Escolha uma categoria.' }, { status: 400 });
    }
    const result = await getFinanceProvider().categorizeTransaction(body.id, body.category);
    return NextResponse.json(result);
  } catch (err) {
    logApiError('[api/transactions/categorize] POST falhou:', err);
    const message = friendlyErrorMessage(err, 'Não consegui salvar a categoria. Tente de novo.');
    const status = message.includes('não encontrada') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
