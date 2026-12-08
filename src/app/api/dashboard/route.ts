import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { currentMonthKey } from '@/lib/month';
import type { DashboardData } from '@/lib/types';

/**
 * GET /api/dashboard?month=YYYY-MM&projectionMonths=12
 * Devolve tudo que a tela precisa num único JSON. Protegida pelo middleware
 * (exige sessão). O provedor é escolhido por FINANCE_PROVIDER (mock por padrão).
 */
export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get('month') || currentMonthKey();
  const projectionMonths = Math.max(1, Math.min(120, Number(req.nextUrl.searchParams.get('projectionMonths') || 12)));

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Parâmetro month inválido. Use YYYY-MM.' }, { status: 400 });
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
    return NextResponse.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao carregar o dashboard.';
    return NextResponse.json({ error: message }, { status: 501 });
  }
}
