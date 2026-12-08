import type { FinanceProvider } from '@/lib/data/provider';
import type {
  Card,
  CategorySpend,
  ClosingChecklistItem,
  FixedBill,
  HistoryPoint,
  Installment,
  MonthKey,
  MonthSummary,
  ProjectionMonth,
} from '@/lib/types';
import { addMonths, monthLabel, monthSeed, monthShort } from '@/lib/month';

/**
 * Provedor com dados FICTÍCIOS, em memória.
 * Baseado no modelo visual original do dashboard (nov/dez/jan), com variação
 * determinística por mês para que qualquer mês selecionado tenha números
 * coerentes. NENHUM dado real do usuário vive aqui.
 */

// ── Cartões ────────────────────────────────────────────────────────────────
export const MOCK_CARDS: Card[] = [
  { id: 'nubank', name: 'Nubank', variant: 'Ultravioleta', last4: '4321', gradient: 'nubank', limit: 12000, closeDay: 28, dueDay: 5, recurringCost: 189.9 },
  { id: 'btg', name: 'BTG Pactual', variant: 'Black', last4: '8890', gradient: 'btg', limit: 25000, closeDay: 15, dueDay: 22, recurringCost: 349.0 },
  { id: 'xp', name: 'XP', variant: 'Visa Infinite', last4: '2210', gradient: 'xp', limit: 18000, closeDay: 2, dueDay: 10, recurringCost: 99.9 },
  { id: 'itau', name: 'Itaú', variant: 'Click Platinum', last4: '7754', gradient: 'itau', limit: 8000, closeDay: 20, dueDay: 27, recurringCost: 59.9 },
];

// Fatura-base de dezembro/2026 por cartão (ordem = MOCK_CARDS).
const BASE_INVOICES = [1284.9, 2146.3, 967.45, 542.1];
const BASE_REVENUE = 14000;

const CATEGORIES: { name: string; color: string; base: number }[] = [
  { name: 'Alimentação', color: '#2dd4ee', base: 1320 },
  { name: 'Compras parceladas', color: '#f472b6', base: 1105 },
  { name: 'Saúde', color: '#34d399', base: 742 },
  { name: 'Casa', color: '#fbbf24', base: 500.75 },
  { name: 'Transporte', color: '#60a5fa', base: 486 },
  { name: 'Lazer', color: '#fb923c', base: 398 },
  { name: 'Assinaturas', color: '#a78bfa', base: 389 },
];

// Parcelas em aberto — com início e fim, para a projeção de meses futuros.
const INSTALLMENT_DEFS: Omit<Installment, 'current' | 'remainingAmount'>[] = [
  { id: 'notebook', name: 'Notebook Dell XPS 14', cardId: 'btg', cardName: 'BTG Pactual', total: 12, monthlyAmount: 412.5, startMonth: '2026-05', endMonth: '2027-04' },
  { id: 'iphone', name: 'iPhone 16 Pro', cardId: 'nubank', cardName: 'Nubank', total: 10, monthlyAmount: 389.9, startMonth: '2026-08', endMonth: '2027-05' },
  { id: 'pos', name: 'Pós em Data Science', cardId: 'xp', cardName: 'XP', total: 6, monthlyAmount: 299.0, startMonth: '2026-10', endMonth: '2027-03' },
  { id: 'sofa', name: 'Sofá retrátil', cardId: 'itau', cardName: 'Itaú', total: 12, monthlyAmount: 274.9, startMonth: '2026-04', endMonth: '2027-03' },
];

const FIXED_BILLS_DEF: Omit<FixedBill, 'amount'>[] = [
  { id: 'aluguel', name: 'Aluguel', detail: 'Apartamento · transferência', day: 10 },
  { id: 'condominio', name: 'Condomínio', detail: 'Boleto mensal', day: 15 },
  { id: 'plano-saude', name: 'Plano de saúde', detail: 'Débito automático', day: 20 },
  { id: 'energia', name: 'Energia elétrica', detail: 'Enel · débito automático', day: 18 },
  { id: 'internet', name: 'Internet fibra', detail: '600 Mb · débito automático', day: 12 },
  { id: 'academia', name: 'Academia', detail: 'Mensalidade', day: 5 },
];

// Valores-base das contas fixas (dez/2026). Energia e plano variam por mês.
const FIXED_BASE: Record<string, number> = {
  aluguel: 2200,
  condominio: 680,
  'plano-saude': 890,
  energia: 312.4,
  internet: 149.9,
  academia: 119,
};

/** Mês de referência do modelo (dezembro/2026). Meses distantes variam ±5%. */
const REFERENCE_MONTH = '2026-12';

function monthDistance(a: MonthKey, b: MonthKey): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (ya - yb) * 12 + (ma - mb);
}

function jitter(month: MonthKey, key: string): number {
  // Variação determinística entre -4% e +4% por mês/chave.
  return 1 + (monthSeed(`${month}:${key}`) - 0.5) * 0.08;
}

function revenueFor(month: MonthKey): number {
  // Julho: receita menor (férias) — é o mês que já começa negativo.
  if (month.endsWith('-07')) return 9800;
  return Math.round(BASE_REVENUE * jitter(month, 'receita'));
}

function installmentsFor(month: MonthKey): Installment[] {
  const out: Installment[] = [];
  for (const def of INSTALLMENT_DEFS) {
    const elapsed = monthDistance(month, def.startMonth);
    if (elapsed < 0 || elapsed >= def.total) continue; // fora do período
    const current = elapsed + 1;
    const remaining = (def.total - current) * def.monthlyAmount;
    out.push({ ...def, current, remainingAmount: Math.round(remaining * 100) / 100 });
  }
  return out;
}

function fixedBillsFor(month: MonthKey): FixedBill[] {
  return FIXED_BILLS_DEF.map((b) => {
    let amount = FIXED_BASE[b.id] ?? 0;
    if (b.id === 'energia') amount = Math.round(312.4 * jitter(month, 'energia') * 100) / 100;
    if (b.id === 'plano-saude') amount = month >= '2027-01' ? 951.5 : 890;
    return { ...b, amount, paid: false };
  });
}

function historyFor(month: MonthKey): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(month, -i);
    const revenue = revenueFor(m);
    const expense = Math.round(
      (BASE_INVOICES.reduce((a, b) => a + b, 0) +
        FIXED_BASE.aluguel + FIXED_BASE.condominio + 890 + 312.4 + 149.9 + 119) *
        jitter(m, 'despesa'),
    );
    points.push({ month: m, label: monthShort(m), revenue, expense });
  }
  return points;
}

export class MockFinanceProvider implements FinanceProvider {
  async getCards(): Promise<Card[]> {
    return MOCK_CARDS;
  }

  async getInstallments(month: MonthKey): Promise<Installment[]> {
    return installmentsFor(month);
  }

  async getFixedBills(month: MonthKey): Promise<FixedBill[]> {
    return fixedBillsFor(month);
  }

  async getMonthSummary(month: MonthKey): Promise<MonthSummary> {
    const revenue = revenueFor(month);
    const invoices = BASE_INVOICES.map((v, i) => {
      const used = Math.round(v * jitter(month, `fatura-${i}`) * 100) / 100;
      return { cardId: MOCK_CARDS[i].id, invoiceTotal: used, limitUsedPct: Math.min(100, Math.round((used / MOCK_CARDS[i].limit) * 100)) };
    });
    const totalCards = invoices.reduce((a, b) => a + b.invoiceTotal, 0);
    const fixed = fixedBillsFor(month);
    const totalFixed = fixed.reduce((a, b) => a + b.amount, 0);
    const totalToPay = Math.round((totalCards + totalFixed) * 100) / 100;
    const projectedBalance = Math.round((revenue - totalToPay) * 100) / 100;
    const installments = installmentsFor(month);
    const installmentsMonthly = Math.round(installments.reduce((a, b) => a + b.monthlyAmount, 0) * 100) / 100;
    const installmentsOpenTotal = Math.round(
      installments.reduce((a, b) => a + b.remainingAmount + b.monthlyAmount, 0) * 100,
    ) / 100;
    const categories: CategorySpend[] = CATEGORIES.map((c, i) => ({
      categoryId: `cat-${i}`,
      name: c.name,
      color: c.color,
      amount: Math.round(c.base * jitter(month, `cat-${i}`) * 100) / 100,
    }));
    const prev = addMonths(month, -1);
    const prevRevenue = revenueFor(prev);
    const delta = ((revenue - prevRevenue) / prevRevenue) * 100;
    const dist = Math.abs(monthDistance(month, REFERENCE_MONTH));
    void dist;

    return {
      month,
      label: monthLabel(month),
      revenue,
      revenueDelta: `${delta >= 0 ? '+' : ''}${delta.toFixed(1).replace('.', ',')}% vs ${monthLabel(prev).split(' ')[0].toLowerCase()}`,
      revenueDeltaUp: delta >= 0,
      totalCards: Math.round(totalCards * 100) / 100,
      totalFixed: Math.round(totalFixed * 100) / 100,
      totalToPay,
      projectedBalance,
      balancePct: Math.round((projectedBalance / revenue) * 100),
      installmentsOpenTotal,
      installmentsMonthly,
      installmentsCount: installments.length,
      categories,
      cards: invoices,
      history: historyFor(month),
    };
  }

  async getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]> {
    const count = Math.max(1, Math.min(120, months)); // até 10 anos
    const out: ProjectionMonth[] = [];
    for (let i = 0; i < count; i++) {
      const m = addMonths(fromMonth, i);
      const installments = installmentsFor(m);
      const inst = installments.reduce((a, b) => a + b.monthlyAmount, 0);
      const recurring = MOCK_CARDS.reduce((a, c) => a + c.recurringCost, 0);
      const fixed = fixedBillsFor(m).reduce((a, b) => a + b.amount, 0);
      // Custo anual fictício: seguro do carro em julho (R$ 2.500).
      const annual = m.endsWith('-07') ? 2500 : 0;
      const committed = Math.round((inst + recurring + fixed + annual) * 100) / 100;
      const expectedRevenue = revenueFor(m);
      out.push({
        month: m,
        label: monthLabel(m, true),
        committed,
        expectedRevenue,
        startsNegative: committed > expectedRevenue,
      });
    }
    return out;
  }

  async getClosingChecklist(month: MonthKey): Promise<ClosingChecklistItem[]> {
    void month;
    return [
      { id: 'faturas', label: 'Faturas dos cartões conferidas', status: 'partial', detail: '3 de 4' },
      { id: 'fixas', label: 'Contas fixas pagas', status: 'partial', detail: '4 de 6' },
      { id: 'receita', label: 'Receita do mês confirmada', status: 'done', detail: 'ok' },
      { id: 'reserva', label: 'Reserva transferida p/ investimentos', status: 'pending', detail: 'pendente' },
    ];
  }
}
