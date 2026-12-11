import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider, getFinanceProviderKind } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { timingHeaders, timingStart } from '@/lib/server-timing';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/bootstrap?month=YYYY-MM — carregamento único do shell
 * (rodada 3, entrega 1).
 *
 * Antes a Home disparava 7 rotas em paralelo e cada método do provedor
 * recarregava o banco (~1.629 chamadas ao repositório por carregamento,
 * timeouts de 300s em produção). Agora é uma chamada só: o provedor
 * carrega o dataset base uma vez (uma consulta por tabela) e calcula
 * dashboard + movimentações + contas + metas + patrimônio + conexões
 * em memória, com a mesma definição de Total despesas em tudo.
 *
 * As rotas individuais continuam existindo para as outras telas/refresh.
 * Protegida pelo middleware (assinatura) + requireSession (registro por
 * aparelho, entrega 4): sessão revogada recebe 401 e o shell volta para
 * o login. É aqui o upgrade transparente do token legado (sem sid ou
 * sem registro): ganha registro em `sessions` e cookie rotacionado,
 * sem precisar entrar de novo. Erro amigável pt-BR, detalhe só no log;
 * duração no Server-Timing (sem dado sensível).
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req, { upgrade: true });
  if (!auth.ok) return auth.response;
  const start = timingStart();
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Mês inválido.' }, { status: 400 });
  }
  try {
    const data = await getFinanceProvider().getBootstrap(month);
    // Contas em USD nunca aparecem (decisão do usuário, item 4).
    const accounts = data.accounts.filter((a) => (a.currencyCode || 'BRL') === 'BRL');
    const res = NextResponse.json(
      { ...data, accounts, provider: getFinanceProviderKind() },
      { headers: timingHeaders('GET /api/bootstrap', start) },
    );
    if (auth.rotatedCookie) res.headers.set('Set-Cookie', auth.rotatedCookie);
    return res;
  } catch (err) {
    logApiError('[api/bootstrap] GET falhou:', err);
    const res = NextResponse.json(
      { error: friendlyErrorMessage(err, 'Não foi possível carregar seus dados.') },
      { status: 500, headers: timingHeaders('GET /api/bootstrap', start) },
    );
    // Mesmo com erro de dados, o cookie rotacionado do upgrade vale.
    if (auth.rotatedCookie) res.headers.set('Set-Cookie', auth.rotatedCookie);
    return res;
  }
}
