import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/memory';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/pluggy/items — conexões Pluggy já salvas (itemIds).
 *
 * App de usuário único: userId fixo 'default' até existir login multiusuário.
 * Devolve os itens salvos pelo widget Pluggy Connect (POST abaixo, no
 * onSuccess) ou pelo webhook `item/created`; o contador da página de
 * Cartões reflete o uso real a partir daqui.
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
    const items = await getRepository().listPluggyItems('default');
    return NextResponse.json({ items });
  } catch (err) {
    logApiError('[api/pluggy/items] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Falha ao listar conexões.') },
      { status: 500 },
    );
  }
}

/**
 * POST /api/pluggy/items { itemId, connectorName?, connectorId?, status? }
 * Salva a conexão criada pelo widget Pluggy Connect (onSuccess devolve o
 * itemId). O `id` do registro é o próprio itemId, então conectar o mesmo
 * item duas vezes atualiza em vez de duplicar. Não dispara o sync aqui:
 * quem chama (o widget, no onSuccess) chama POST /api/pluggy/sync em
 * seguida, para o usuário ver o progresso/erro do sync na tela.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as {
    itemId?: string;
    connectorName?: string;
    connectorId?: number;
    status?: string;
  } | null;
  const itemId = typeof body?.itemId === 'string' ? body.itemId.trim() : '';
  if (!itemId) {
    return NextResponse.json({ error: 'Conexão não identificada.' }, { status: 400 });
  }
  try {
    const item = await getRepository().savePluggyItem({
      id: itemId,
      userId: 'default',
      itemId,
      connectorName: body?.connectorName,
      status: body?.status ?? 'ACTIVE',
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    logApiError('[api/pluggy/items] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Falha ao salvar a conexão.') },
      { status: 500 },
    );
  }
}
