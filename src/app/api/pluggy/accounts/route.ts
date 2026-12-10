import { NextRequest, NextResponse } from 'next/server';
import { listAccounts } from '@/lib/pluggy/client';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';

/** GET /api/pluggy/accounts?itemId=... — contas (banco/cartão/investimento) de um Item. */
export async function GET(req: NextRequest) {
  const itemId = req.nextUrl.searchParams.get('itemId');
  if (!itemId) return NextResponse.json({ error: 'Conexão não identificada.' }, { status: 400 });
  try {
    const accounts = await listAccounts(itemId);
    return NextResponse.json({ results: accounts });
  } catch (err) {
    logApiError('[api/pluggy/accounts] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Falha ao listar contas.') },
      { status: 500 },
    );
  }
}
