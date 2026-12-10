import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import type { PhysicalAsset } from '@/lib/types';

/**
 * GET /api/physical-assets — patrimônio físico (imóveis, veículos, outros).
 * POST — cadastra um bem. Body: { name, type ('IMOVEL' | 'VEICULO' |
 * 'OUTRO'), value }. DELETE — remove um bem. Body: { id }.
 * Valores zero ou negativos devolvem 400.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const assets = await getFinanceProvider().listPhysicalAssets();
    return NextResponse.json({ assets });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao carregar patrimônio.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { name?: string; type?: string; value?: number };
    const asset = await getFinanceProvider().createPhysicalAsset({
      name: typeof body.name === 'string' ? body.name : '',
      type: body.type as PhysicalAsset['type'],
      value: typeof body.value === 'number' ? body.value : NaN,
    });
    return NextResponse.json({ asset }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao cadastrar bem.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const body = (await req.json()) as { id?: string };
    if (typeof body.id !== 'string' || !body.id) {
      return NextResponse.json({ error: 'Informe o id do bem.' }, { status: 400 });
    }
    await getFinanceProvider().deletePhysicalAsset(body.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao remover bem.';
    const status = message.includes('não encontrado') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
