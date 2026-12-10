import { NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';

/**
 * GET /api/accounts — saldos persistidos das contas (banco), por moeda.
 * Lê a tabela `accounts`, alimentada pelo sync da Pluggy — nunca chama a
 * API da Pluggy ao vivo. Sem contas, devolve { accounts: [] } (estado
 * vazio honesto, nunca saldo inventado).
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const accounts = await getFinanceProvider().getAccounts();
    return NextResponse.json({ accounts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao carregar contas.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
