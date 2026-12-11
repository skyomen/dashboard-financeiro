import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider, getFinanceProviderKind } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { DashboardData } from '@/lib/types';

/**
 * GET /api/dashboard?month=YYYY-MM&projectionMonths=60
 * Devolve tudo que a tela precisa num único JSON. Protegida pelo middleware
 * (exige sessão). O provedor é escolhido por FINANCE_PROVIDER (db por padrão).
 *
 * Além do DashboardData, devolve `provider` ('mock' | 'db') e `isEmpty`
 * (true quando não há cartões, parcelas, contas fixas, receita nem valores
 * a pagar — a UI usa para o banner de "nenhum dado ainda").
 */
export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  const projectionMonths = Math.max(1, Math.min(120, Number(req.nextUrl.searchParams.get('projectionMonths') || 12)));

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Mês inválido.' }, { status: 400 });
  }

  try {
    const provider = getFinanceProvider();
    const [summary, cards, installments, fixedBills, projection, checklist] = await Promise.all([
      provider.getMonthSummary(month),
      provider.getCards(),
      provider.getInstallments(month),
      provider.getFixedBills(month),
      provider.getProjection(month, projectionMonths),
      provider.getClosingChecklist(month),
    ]);
    const data: DashboardData = { summary, cards, installments, fixedBills, projection, checklist };
    const isEmpty =
      cards.length === 0 &&
      installments.length === 0 &&
      fixedBills.length === 0 &&
      summary.revenue === 0 &&
      summary.totalToPay === 0;
    return NextResponse.json({ ...data, provider: getFinanceProviderKind(), isEmpty });
  } catch (err) {
    // Item 14: detalhe técnico só no log; a tela recebe só o genérico.
    logApiError('[api/dashboard] GET falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Erro ao carregar o dashboard.') },
      // 500 como todas as outras rotas (era 501, que significa "não
      // implementado" — a falha aqui é de infraestrutura, ex.: pooler).
      { status: 500 },
    );
  }
}
