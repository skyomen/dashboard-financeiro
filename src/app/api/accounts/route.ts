import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { timingHeaders, timingStart } from '@/lib/server-timing';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/accounts — saldos persistidos das contas (banco), em BRL.
 * Lê a tabela `accounts`, alimentada pelo sync da Pluggy — nunca chama a
 * API da Pluggy ao vivo. Sem contas, devolve { accounts: [] } (estado
 * vazio honesto, nunca saldo inventado).
 *
 * Decisão do usuário (2026-12-10, item 4 da finalização): contas em dólar
 * não são exibidas nem entram em nenhum total ou lista — a rota já as
 * exclui aqui, sem conversão (não há taxa de câmbio no app).
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const start = timingStart();
  try {
    const accounts = await getFinanceProvider().getAccounts();
    // Só BRL: contas em USD ficam fora da resposta (decisão do usuário,
    // 2026-12-10, item 4) — nenhum total ou lista as vê.
    const brlOnly = accounts.filter((a) => (a.currencyCode || 'BRL') === 'BRL');
    return NextResponse.json({ accounts: brlOnly }, { headers: timingHeaders('GET /api/accounts', start) });
  } catch (err) {
    logApiError('[api/accounts] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar contas.') },
      { status: 500 },
    );
  }
}

/**
 * POST /api/accounts — cria conta manual (rodada 3). Body: { name, kind
 * ('corrente' | 'poupanca' | 'carteira'), initialBalance?, dueDay
 * (0 = na hora/Pix; 1–31 = dia fixo no mês seguinte) }. Nome duplicado,
 * tipo inválido e dia fora de 0–31 devolvem 400 amigável. Sem migração:
 * kind/dueDay vivem codificados no subtype (ver engine.ts).
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const start = timingStart();
  try {
    const body = (await req.json()) as {
      name?: string;
      kind?: string;
      initialBalance?: number;
      dueDay?: number;
    };
    const account = await getFinanceProvider().createAccount({
      name: typeof body.name === 'string' ? body.name : '',
      kind: body.kind as 'corrente' | 'poupanca' | 'carteira',
      initialBalance: typeof body.initialBalance === 'number' ? body.initialBalance : undefined,
      dueDay: typeof body.dueDay === 'number' ? body.dueDay : NaN,
    });
    return NextResponse.json(
      { account },
      { status: 201, headers: timingHeaders('POST /api/accounts', start) },
    );
  } catch (err) {
    logApiError('[api/accounts] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Não foi possível criar a conta.') },
      { status: 400, headers: timingHeaders('POST /api/accounts', start) },
    );
  }
}
