import { NextRequest, NextResponse } from 'next/server';
import { listAccounts } from '@/lib/pluggy/client';

/** GET /api/pluggy/accounts?itemId=... — contas (banco/cartão/investimento) de um Item. */
export async function GET(req: NextRequest) {
  const itemId = req.nextUrl.searchParams.get('itemId');
  if (!itemId) return NextResponse.json({ error: 'Parâmetro itemId é obrigatório.' }, { status: 400 });
  try {
    const accounts = await listAccounts(itemId);
    return NextResponse.json({ results: accounts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao listar contas.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
