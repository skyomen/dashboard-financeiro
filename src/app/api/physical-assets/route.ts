import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { PhysicalAsset } from '@/lib/types';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/physical-assets — patrimônio físico (imóveis, veículos, outros).
 * POST — cadastra um bem. Body: { name, type ('IMOVEL' | 'VEICULO' |
 * 'OUTRO'), value }. DELETE — remove um bem. Body: { id }.
 * Valores zero ou negativos devolvem 400.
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
    const assets = await getFinanceProvider().listPhysicalAssets();
    return NextResponse.json({ assets });
  } catch (err) {
    logApiError('[api/physical-assets] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar patrimônio.') },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as { name?: string; type?: string; value?: number };
    const asset = await getFinanceProvider().createPhysicalAsset({
      name: typeof body.name === 'string' ? body.name : '',
      type: body.type as PhysicalAsset['type'],
      value: typeof body.value === 'number' ? body.value : NaN,
    });
    return NextResponse.json({ asset }, { status: 201 });
  } catch (err) {
    logApiError('[api/physical-assets] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao cadastrar bem.') },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as { id?: string };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Bem não identificado.' }, { status: 400 });
    }
    await getFinanceProvider().deletePhysicalAsset(body.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError('[api/physical-assets] DELETE falhou:', err);
    const message = friendlyErrorMessage(err, 'Erro ao remover bem.');
    const status = message.includes('não encontrado') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
