import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider, getFinanceProviderKind } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { timingHeaders, timingStart } from '@/lib/server-timing';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/dashboard?month=YYYY-MM&projectionMonths=60
 * Devolve tudo que a tela precisa num único JSON. Protegida pelo middleware
 * (exige sessão). O provedor é escolhido por FINANCE_PROVIDER (db por padrão).
 *
 * Além do DashboardData, devolve `provider` ('mock' | 'db') e `isEmpty`
 * (true quando não há cartões, contas, parcelas, contas fixas,
 * movimentações, receita nem valores a pagar).
 *
 * Rodada 3: um dataset só (getDashboard) em vez de 6 métodos em paralelo
 * recarregando o banco. O shell usa /api/bootstrap; esta rota continua
 * para quem só precisa do dashboard.
 */
export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const start = timingStart();
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  const projectionMonths = Math.max(1, Math.min(120, Number(req.nextUrl.searchParams.get('projectionMonths') || 12)));

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Mês inválido.' }, { status: 400 });
  }

  try {
    const data = await getFinanceProvider().getDashboard(month, projectionMonths);
    return NextResponse.json(
      { ...data, provider: getFinanceProviderKind() },
      { headers: timingHeaders('GET /api/dashboard', start) },
    );
  } catch (err) {
    // Item 14: detalhe técnico só no log; a tela recebe só o genérico.
    logApiError('[api/dashboard] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar o dashboard.') },
      { status: 500, headers: timingHeaders('GET /api/dashboard', start) },
    );
  }
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

