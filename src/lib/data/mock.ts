import type { FinanceProvider } from '@/lib/data/provider';
import type {
  AccountSummary,
  Card,
  CategoryGoal,
  CategorySpend,
  ClosingChecklistItem,
  FixedBill,
  HistoryPoint,
  Installment,
  MonthKey,
  MonthSummary,
  MonthTimelineEvent,
  PaymentMethod,
  PaymentPeriod,
  PhysicalAsset,
  ProjectionMonth,
  RecurrenceSuggestion,
  Transaction,
  UserProfile,
} from '@/lib/types';
import { PAYMENT_METHOD_LABELS } from '@/lib/types';
import { validateProfilePatch } from '@/lib/profile';
import {
  addMonths,
  currentMonthKey,
  monthLabel,
  monthSeed,
  monthShort,
  parseMonthKey,
  toMonthKey,
} from '@/lib/month';
import {
  clampDay,
  cycleRange,
  daysInMonth,
  dueDateForInvoice,
  invoiceMonthDueIn,
  invoiceMonthForDate,
  isoDate,
} from '@/lib/billing';
import { getRepository } from '@/lib/db/memory';
import { installmentInMonth } from '@/lib/db/repository';
import { detectRecurrences, normalizeDescription } from '@/lib/data/recurrence';

/** App de usuário único: userId fixo até existir login multiusuário. */
const USER_ID = 'default';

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

// As faturas NÃO são mais valores fixos por mês: derivam das movimentações
// do ciclo de cada cartão (ver invoiceDetailFor). Manter valores fixos
// escondia o ciclo real.
/** Dia do mês em que a receita é recebida (dia 5: paga os vencimentos do mês). */
export const INCOME_DAY = 5;
const BASE_REVENUE = 14000;

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Cores por categoria (os valores agora derivam do ciclo — ver categoriesFor). */
export const CATEGORIES: { name: string; color: string }[] = [
  { name: 'Alimentação', color: '#56b6e8' },
  { name: 'Compras parceladas', color: '#f472b6' },
  { name: 'Saúde', color: '#34d399' },
  { name: 'Casa', color: '#f2b84b' },
  { name: 'Transporte', color: '#60a5fa' },
  { name: 'Lazer', color: '#f2a06b' },
  { name: 'Assinaturas', color: '#a78bfa' },
];

// Parcelas em aberto — com início e fim, para a projeção de meses futuros.
// chargeDay é o dia do mês em que a parcela é cobrada no cartão: ele define
// em qual ciclo (fatura) o valor mensal cai.
const INSTALLMENT_DEFS: Omit<Installment, 'current' | 'remainingAmount'>[] = [
  { id: 'notebook', name: 'Notebook Dell XPS 14', cardId: 'btg', cardName: 'BTG Pactual', total: 12, monthlyAmount: 412.5, startMonth: '2026-05', endMonth: '2027-04', chargeDay: 12 },
  { id: 'iphone', name: 'iPhone 16 Pro', cardId: 'nubank', cardName: 'Nubank', total: 10, monthlyAmount: 389.9, startMonth: '2026-08', endMonth: '2027-05', chargeDay: 8 },
  { id: 'pos', name: 'Pós em Data Science', cardId: 'xp', cardName: 'XP', total: 6, monthlyAmount: 299.0, startMonth: '2026-10', endMonth: '2027-03', chargeDay: 20 },
  { id: 'sofa', name: 'Sofá retrátil', cardId: 'itau', cardName: 'Itaú', total: 12, monthlyAmount: 274.9, startMonth: '2026-04', endMonth: '2027-03', chargeDay: 5 },
];

const FIXED_BILLS_DEF: Omit<FixedBill, 'amount'>[] = [
  { id: 'aluguel', name: 'Aluguel', detail: 'Apartamento · Pix', day: 10, paymentMethod: 'pix', isFixed: true, isRecurring: true, source: 'mock' },
  { id: 'condominio', name: 'Condomínio', detail: 'Boleto mensal', day: 15, paymentMethod: 'boleto', isFixed: true, isRecurring: true, source: 'mock' },
  { id: 'plano-saude', name: 'Plano de saúde', detail: 'Débito automático', day: 20, paymentMethod: 'debito', isFixed: true, isRecurring: true, source: 'mock' },
  { id: 'energia', name: 'Energia elétrica', detail: 'Enel · débito automático', day: 18, paymentMethod: 'debito', isFixed: true, isRecurring: true, source: 'mock' },
  { id: 'internet', name: 'Internet fibra', detail: '600 Mb · débito automático', day: 12, paymentMethod: 'debito', isFixed: true, isRecurring: true, source: 'mock' },
  { id: 'academia', name: 'Academia', detail: 'Mensalidade', day: 5, paymentMethod: 'debito', isFixed: true, isRecurring: true, source: 'mock' },
  // Recorrentes sem valor fixo: não aparecem no total de fixas nem na
  // projeção como conta fixa — vivem na página de Movimentações e na seção
  // "Recorrentes" da página de Contas Fixas. Ex.: Netflix.
  { id: 'netflix', name: 'Netflix', detail: 'Assinatura · Nubank', day: 8, paymentMethod: 'cartao', cardId: 'nubank', isFixed: false, isRecurring: true, source: 'mock' },
  { id: 'spotify', name: 'Spotify', detail: 'Assinatura · Nubank', day: 8, paymentMethod: 'cartao', cardId: 'nubank', isFixed: false, isRecurring: true, source: 'mock' },
];

// Valores-base das contas fixas (dez/2026). Energia e plano variam por mês.
const FIXED_BASE: Record<string, number> = {
  aluguel: 2200,
  condominio: 680,
  'plano-saude': 890,
  energia: 312.4,
  internet: 149.9,
  academia: 119,
  netflix: 55.9,
  spotify: 21.9,
};

// ── Movimentações ────────────────────────────────────────────────────────
// Gastos do mês: assinaturas e contas que se repetem (TIM, Netflix, aluguel
// via Pix) e gastos variáveis (supermercado, restaurante...). Os variáveis
// mudam bastante de valor mês a mês, então a detecção de recorrência não
// os sugere — só os de valor estável. Tudo fictício e determinístico.
interface TxDef {
  description: string;
  category: string;
  channel: PaymentMethod;
  cardId?: string;
  accountLabel?: string;
  /** Valor fixo, ou [mín, máx] quando o gasto varia mês a mês. */
  amount: number | [number, number];
}

const TX_DEFS: TxDef[] = [
  { description: 'TIM Controle', category: 'Assinaturas', channel: 'cartao', cardId: 'nubank', amount: 109.9 },
  { description: 'Netflix', category: 'Assinaturas', channel: 'cartao', cardId: 'nubank', amount: 55.9 },
  { description: 'Spotify', category: 'Assinaturas', channel: 'cartao', cardId: 'nubank', amount: 21.9 },
  { description: 'iCloud+', category: 'Assinaturas', channel: 'cartao', cardId: 'nubank', amount: 34.9 },
  { description: 'Amazon Prime', category: 'Assinaturas', channel: 'cartao', cardId: 'btg', amount: 19.9 },
  { description: 'Aluguel · Pix para Imobiliária', category: 'Casa', channel: 'pix', accountLabel: 'Conta corrente', amount: 2200 },
  { description: 'Supermercado Pão de Açúcar', category: 'Alimentação', channel: 'cartao', cardId: 'nubank', amount: [180, 520] },
  { description: 'Restaurante', category: 'Alimentação', channel: 'cartao', cardId: 'xp', amount: [45, 160] },
  { description: 'Combustível', category: 'Transporte', channel: 'cartao', cardId: 'btg', amount: [120, 260] },
  { description: 'Farmácia', category: 'Saúde', channel: 'cartao', cardId: 'itau', amount: [40, 180] },
  { description: 'Uber', category: 'Transporte', channel: 'cartao', cardId: 'nubank', amount: [25, 90] },
];

/** Gera as movimentações de um mês (ids determinísticos, para as flags
 * manuais sobreviverem entre requisições). Sem flags aplicadas — quem
 * aplica regras e flags é getTransactions(). */
function rawTransactionsFor(month: MonthKey): Transaction[] {
  const txs: Transaction[] = TX_DEFS.map((def) => {
    const key = normalizeDescription(def.description);
    const amount =
      typeof def.amount === 'number'
        ? def.amount
        : Math.round((def.amount[0] + monthSeed(`${month}:${key}`) * (def.amount[1] - def.amount[0])) * 100) / 100;
    const day = 1 + Math.floor(monthSeed(`${month}:${key}:dia`) * 27);
    return {
      id: `tx:${month}:${key}`,
      cardId: def.cardId,
      description: def.description,
      category: def.category,
      amount,
      date: `${month}-${String(day).padStart(2, '0')}`,
      type: 'DEBIT' as const,
      status: 'POSTED' as const,
      paymentType: 'SINGLE' as const,
      channel: def.channel,
      accountLabel: def.accountLabel,
    };
  });
  /* TAREFA 6 · F9 (MOCK APENAS — não afeta produção): a receita do mês
     como lançamento CREDIT no dia INCOME_DAY, com o mesmo valor de
     `revenueFor(month)` que a Home/Análise mostram como "Receita do
     mês". Sem ela, Movimentações mostrava "Entradas +R$ 0,00" enquanto
     Home e Análise mostravam R$ 14.357,00 — números inconsistentes no
     ambiente de teste. */
  txs.push({
    id: `tx:${month}:receita`,
    cardId: undefined,
    description: 'Receita · MK Data Solutions',
    category: 'Receita',
    amount: revenueFor(month),
    date: `${month}-${String(INCOME_DAY).padStart(2, '0')}`,
    type: 'CREDIT' as const,
    status: 'POSTED' as const,
    paymentType: 'SINGLE' as const,
    channel: 'pix',
    accountLabel: 'Conta corrente',
  });
  return txs;
}

/**
 * Todas as contas do mês: modelo + edições/criações do usuário − excluídas.
 * Contas editadas entram com o valor editado (sem jitter); contas criadas
 * valem para todos os meses (são obrigações mensais).
 */
async function allBillsFor(month: MonthKey): Promise<FixedBill[]> {
  const repo = getRepository();
  const [overrides, deleted] = await Promise.all([
    repo.listFixedBillOverrides(USER_ID),
    repo.listDeletedFixedBillIds(USER_ID),
  ]);
  const overrideById = new Map(overrides.map((b) => [b.id, b]));
  const out: FixedBill[] = [];
  for (const def of FIXED_BILLS_DEF) {
    if (deleted.includes(def.id)) continue;
    const ov = overrideById.get(def.id);
    if (ov) {
      out.push({ ...ov, paid: false });
      continue;
    }
    let amount = FIXED_BASE[def.id] ?? 0;
    if (def.id === 'energia') amount = Math.round(312.4 * jitter(month, 'energia') * 100) / 100;
    if (def.id === 'plano-saude') amount = month >= '2027-01' ? 951.5 : 890;
    out.push({ ...def, amount, paid: false });
  }
  for (const ov of overrides) {
    if (!FIXED_BILLS_DEF.some((d) => d.id === ov.id)) out.push({ ...ov, paid: false });
  }
  return out;
}

/** Meses de histórico no início da janela de projeção, para comparar
 * planejado vs realizado. A janela total é `months` meses. */
const PROJECTION_PAST_MONTHS = 6;

export function monthDistance(a: MonthKey, b: MonthKey): number {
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

/** Parcelas ativas no mês, a partir das definições (mock ou banco). */
export function installmentsFor(
  month: MonthKey,
  defs: Omit<Installment, 'current' | 'remainingAmount'>[] = INSTALLMENT_DEFS,
): Installment[] {
  const out: Installment[] = [];
  for (const def of defs) {
    const view = installmentInMonth(def, month);
    if (view) out.push(view);
  }
  return out;
}

/** Contas FIXAS do mês (isFixed) — é o que alimenta o total de fixas do
 * resumo e a projeção. Recorrentes sem valor fixo (Netflix, Spotify)
 * ficam de fora daqui; aparecem em listBills(). */
async function fixedBillsFor(month: MonthKey): Promise<FixedBill[]> {
  return (await allBillsFor(month)).filter((b) => b.isFixed);
}

// ── Ciclo de faturamento ───────────────────────────────────────────────
// A fatura do mês M de um cartão é a soma dos gastos do ciclo que fecha
// nele: movimentações com data dentro do ciclo + parcelas cuja cobrança
// (chargeDay) cai no ciclo. Nada aqui é valor fixo por mês.

export interface InvoiceDetail {
  card: Card;
  invoiceTotal: number;
  txTotal: number;
  instTotal: number;
  cycleStart: string;
  cycleEnd: string;
  dueDate: string;
  dueMonth: MonthKey;
}

/** Quanto deste parcelamento cai na fatura do mês (pela data da cobrança). */
export function installmentAmountInInvoice(
  card: Card,
  def: Omit<Installment, 'current' | 'remainingAmount'>,
  invoiceMonth: MonthKey,
): number {
  let total = 0;
  for (let k = 0; k < def.total; k++) {
    const calMonth = addMonths(def.startMonth, k);
    const { year, monthIndex0 } = parseMonthKey(calMonth);
    const day = clampDay(def.chargeDay, year, monthIndex0);
    const chargeDate = `${calMonth}-${String(day).padStart(2, '0')}`;
    if (invoiceMonthForDate(card, chargeDate) === invoiceMonth) total += def.monthlyAmount;
  }
  return total;
}

/** Fatura do ciclo que fecha no mês: gastos do ciclo + parcelas do ciclo.
 * Usa as movimentações com os overrides aplicados (edições do usuário),
 * para a edição de um lançamento refletir na fatura do ciclo. */
export async function invoiceDetailFor(
  getTx: (month: MonthKey) => Promise<Transaction[]>,
  card: Card,
  invoiceMonth: MonthKey,
  installmentDefs: Omit<Installment, 'current' | 'remainingAmount'>[] = INSTALLMENT_DEFS,
): Promise<InvoiceDetail> {
  const { start, end } = cycleRange(card, invoiceMonth);
  const startMonth = start.slice(0, 7);
  const endMonth = end.slice(0, 7);
  let txTotal = 0;
  // O ciclo pode começar no mês anterior: gerar os dois meses e filtrar
  // pela data. Os overrides já vêm aplicados em getTransactions().
  const months = startMonth === endMonth ? [startMonth] : [startMonth, endMonth];
  for (const m of months) {
    for (const tx of await getTx(m)) {
      if (tx.cardId === card.id && tx.type === 'DEBIT' && tx.date >= start && tx.date <= end) {
        txTotal += tx.amount;
      }
    }
  }
  let instTotal = 0;
  for (const def of installmentDefs) {
    if (def.cardId !== card.id) continue;
    instTotal += installmentAmountInInvoice(card, def, invoiceMonth);
  }
  const due = dueDateForInvoice(card, invoiceMonth);
  return {
    card,
    invoiceTotal: round2(txTotal + instTotal),
    txTotal: round2(txTotal),
    instTotal: round2(instTotal),
    cycleStart: start,
    cycleEnd: end,
    dueDate: isoDate(due),
    dueMonth: toMonthKey(due.getFullYear(), due.getMonth()),
  };
}

export interface DueTotals {
  /** Uma entrada por cartão: a fatura cujo vencimento cai no mês. */
  invoicesDue: InvoiceDetail[];
  totalCardsDue: number;
  /** Contas fixas fora do cartão, com vencimento no mês. Contas pagas no
   * cartão já estão dentro da fatura e não somam aqui (não contar 2x). */
  fixed: FixedBill[];
  totalFixed: number;
  totalToPay: number;
}

/** Tudo que vence no mês M: faturas com vencimento em M + fixas de M. */
export async function dueTotals(
  getTx: (month: MonthKey) => Promise<Transaction[]>,
  month: MonthKey,
  cards: Card[],
  fixedBills: FixedBill[],
  installmentDefs: Omit<Installment, 'current' | 'remainingAmount'>[] = INSTALLMENT_DEFS,
): Promise<DueTotals> {
  const invoicesDue = await Promise.all(
    cards.map((card) =>
      invoiceDetailFor(getTx, card, invoiceMonthDueIn(card, month), installmentDefs),
    ),
  );
  const totalCardsDue = round2(invoicesDue.reduce((a, i) => a + i.invoiceTotal, 0));
  const fixed = fixedBills.filter((b) => b.paymentMethod !== 'cartao');
  const totalFixed = round2(fixed.reduce((a, b) => a + b.amount, 0));
  return { invoicesDue, totalCardsDue, fixed, totalFixed, totalToPay: round2(totalCardsDue + totalFixed) };
}

/** Gasto por categoria: movimentações do ciclo, por categoria, + parcelas
 * atribuídas à fatura do mês como "Compras parceladas". Usa as
 * movimentações com os overrides aplicados. */
export async function categoriesFor(
  getTx: (month: MonthKey) => Promise<Transaction[]>,
  month: MonthKey,
  cards: Card[],
  installmentDefs: Omit<Installment, 'current' | 'remainingAmount'>[] = INSTALLMENT_DEFS,
  colorByName: Map<string, string> = new Map(CATEGORIES.map((c) => [c.name, c.color])),
): Promise<CategorySpend[]> {
  const byCat = new Map<string, number>();
  for (const card of cards) {
    const { start, end } = cycleRange(card, month);
    const startMonth = start.slice(0, 7);
    const endMonth = end.slice(0, 7);
    const months = startMonth === endMonth ? [startMonth] : [startMonth, endMonth];
    for (const m of months) {
      for (const tx of await getTx(m)) {
        if (tx.cardId === card.id && tx.type === 'DEBIT' && tx.date >= start && tx.date <= end) {
          byCat.set(tx.category, round2((byCat.get(tx.category) ?? 0) + tx.amount));
        }
      }
    }
  }
  let instTotal = 0;
  for (const card of cards) {
    for (const def of installmentDefs) {
      if (def.cardId !== card.id) continue;
      instTotal += installmentAmountInInvoice(card, def, month);
    }
  }
  if (instTotal > 0) {
    byCat.set('Compras parceladas', round2((byCat.get('Compras parceladas') ?? 0) + instTotal));
  }
  return [...byCat.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], i) => ({
      categoryId: `cat-${i}`,
      name,
      color: colorByName.get(name) ?? '#56b6e8',
      amount,
    }));
}

/** Linha do tempo do mês: receita no dia INCOME_DAY e depois os vencimentos
 * em ordem, com o saldo acumulado. O mês é avaliado sozinho (começa em 0):
 * o saldo final é o saldo previsto do mês. */
export function buildTimeline(
  month: MonthKey,
  revenue: number,
  due: DueTotals,
): { events: MonthTimelineEvent[]; periods: PaymentPeriod[]; covers: boolean; shortfall: number } {
  const { year, monthIndex0 } = parseMonthKey(month);
  const raw: Omit<MonthTimelineEvent, 'balanceAfter'>[] = [
    {
      id: `income:${month}`,
      day: INCOME_DAY,
      date: `${month}-${String(INCOME_DAY).padStart(2, '0')}`,
      kind: 'income',
      label: 'Receita do mês',
      detail: `Recebida no dia ${INCOME_DAY}`,
      amount: revenue,
    },
    ...due.invoicesDue.map((inv) => ({
      id: `inv:${inv.card.id}:${month}`,
      day: Number(inv.dueDate.split('-')[2]),
      date: inv.dueDate,
      kind: 'invoice' as const,
      label: `Fatura ${inv.card.name}`,
      detail: `Vence dia ${Number(inv.dueDate.split('-')[2])} · fatura do ciclo ${inv.cycleStart.slice(8, 10)}/${inv.cycleStart.slice(5, 7)}–${inv.cycleEnd.slice(8, 10)}/${inv.cycleEnd.slice(5, 7)}`,
      amount: -inv.invoiceTotal,
      cardId: inv.card.id,
    })),
    ...due.fixed.map((b) => ({
      id: `bill:${b.id}:${month}`,
      day: b.day,
      date: `${month}-${String(Math.min(b.day, daysInMonth(year, monthIndex0))).padStart(2, '0')}`,
      kind: 'bill' as const,
      label: b.name,
      detail: b.detail,
      amount: -b.amount,
    })),
  ];
  const kindOrder = { income: 0, invoice: 1, bill: 2 };
  raw.sort(
    (a, b) =>
      a.day - b.day ||
      kindOrder[a.kind] - kindOrder[b.kind] ||
      a.label.localeCompare(b.label, 'pt-BR'),
  );
  let balance = 0;
  const events: MonthTimelineEvent[] = raw.map((e) => {
    balance = round2(balance + e.amount);
    return { ...e, balanceAfter: balance };
  });
  const covers = balance >= 0;
  const shortfall = covers ? 0 : round2(-balance);
  // Períodos de pagamento: vencimentos com até 3 dias de distância ficam no
  // mesmo bloco (ex.: cartões que vencem dia 7 e dia 10).
  const dues = events.filter((e) => e.kind !== 'income');
  const periods: PaymentPeriod[] = [];
  let current: MonthTimelineEvent[] = [];
  const flush = () => {
    if (current.length === 0) return;
    const startDay = current[0].day;
    const endDay = current[current.length - 1].day;
    const totalDue = round2(current.reduce((a, e) => a - e.amount, 0));
    const balanceAfter = current[current.length - 1].balanceAfter;
    const monthName = monthLabel(month).split(' de ')[0].toLowerCase();
    periods.push({
      id: `periodo-${startDay}-${endDay}`,
      label: startDay === endDay ? `dia ${startDay} de ${monthName}` : `${startDay} a ${endDay} de ${monthName}`,
      startDay,
      endDay,
      totalDue,
      balanceAfter,
      covered: balanceAfter >= 0,
    });
    current = [];
  };
  for (const e of dues) {
    if (current.length > 0 && e.day - current[current.length - 1].day > 3) flush();
    current.push(e);
  }
  flush();
  return { events, periods, covers, shortfall };
}

/** Receita × Despesa dos últimos 6 meses — despesa = o que venceu no mês. */
export async function historyFor(
  getTx: (month: MonthKey) => Promise<Transaction[]>,
  month: MonthKey,
  cards: Card[],
  revenueForFn: (month: MonthKey) => Promise<number> | number,
  fixedBillsForFn: (month: MonthKey) => Promise<FixedBill[]>,
): Promise<HistoryPoint[]> {
  const points: HistoryPoint[] = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(month, -i);
    const revenue = await revenueForFn(m);
    const fixed = (await fixedBillsForFn(m)).filter((b) => b.isFixed);
    const due = await dueTotals(getTx, m, cards, fixed);
    points.push({ month: m, label: monthShort(m), revenue, expense: due.totalToPay });
  }
  return points;
}

export class MockFinanceProvider implements FinanceProvider {
  async getCards(): Promise<Card[]> {
    // O repositório em memória começa vazio: os cartões fictícios vivem
    // aqui no mock. Edições de fechamento/vencimento salvas no repositório
    // passam por cima da definição fictícia com o mesmo id.
    const stored = await getRepository().listCards(USER_ID);
    const byId = new Map(MOCK_CARDS.map((c) => [c.id, c]));
    for (const c of stored) byId.set(c.id, c);
    return [...byId.values()];
  }

  /** Edita o ciclo do cartão: dia de fechamento e/ou de vencimento (1–31). */
  async updateCard(
    id: string,
    patch: Partial<{ closeDay: number; dueDay: number }>,
  ): Promise<Card> {
    const current = (await this.getCards()).find((c) => c.id === id);
    if (!current) throw new Error('Cartão não encontrado.');
    const next: Card = { ...current, ...patch };
    if (
      patch.closeDay !== undefined &&
      (!Number.isInteger(next.closeDay) || next.closeDay < 1 || next.closeDay > 31)
    ) {
      throw new Error('O dia de fechamento precisa ser de 1 a 31.');
    }
    if (
      patch.dueDay !== undefined &&
      (!Number.isInteger(next.dueDay) || next.dueDay < 1 || next.dueDay > 31)
    ) {
      throw new Error('O dia de vencimento precisa ser de 1 a 31.');
    }
    await getRepository().upsertCard(USER_ID, next);
    return next;
  }

  async getInstallments(month: MonthKey): Promise<Installment[]> {
    return installmentsFor(month);
  }

  async getFixedBills(month: MonthKey): Promise<FixedBill[]> {
    return fixedBillsFor(month);
  }

  /** Contas fixas + recorrentes sem valor fixo, para a página de Contas. */
  async listBills(month: MonthKey): Promise<{ fixed: FixedBill[]; recurringOnly: FixedBill[] }> {
    const all = await allBillsFor(month);
    return {
      fixed: all.filter((b) => b.isFixed),
      recurringOnly: all.filter((b) => b.isRecurring && !b.isFixed),
    };
  }

  async createFixedBill(input: {
    name: string;
    amount: number;
    day: number;
    paymentMethod: PaymentMethod;
    cardId?: string;
    isFixed?: boolean;
    isRecurring?: boolean;
    detail?: string;
  }): Promise<FixedBill> {
    const name = input.name.trim();
    if (!name) throw new Error('Dê um nome para a conta (ex.: Aluguel).');
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('O valor precisa ser maior que zero.');
    }
    if (!Number.isInteger(input.day) || input.day < 1 || input.day > 31) {
      throw new Error('O dia do vencimento precisa ser de 1 a 31.');
    }
    if (!['cartao', 'pix', 'boleto', 'debito'].includes(input.paymentMethod)) {
      throw new Error('Forma de pagamento inválida.');
    }
    const cards = await this.getCards();
    const bill: FixedBill = {
      id: `custom-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name,
      detail:
        input.detail?.trim() ||
        (input.paymentMethod === 'cartao'
          ? `Cartão · ${cards.find((c) => c.id === input.cardId)?.name ?? ''}`.trim()
          : PAYMENT_METHOD_LABELS[input.paymentMethod]),
      day: input.day,
      amount: Math.round(input.amount * 100) / 100,
      paymentMethod: input.paymentMethod,
      cardId: input.paymentMethod === 'cartao' ? input.cardId : undefined,
      isFixed: input.isFixed ?? true,
      isRecurring: input.isRecurring ?? false,
      source: 'manual',
    };
    await getRepository().upsertFixedBill(USER_ID, bill);
    return bill;
  }

  async updateFixedBill(
    id: string,
    patch: Partial<{
      name: string;
      amount: number;
      day: number;
      detail: string;
      paymentMethod: PaymentMethod;
      cardId?: string;
      isRecurring: boolean;
      isFixed: boolean;
    }>,
  ): Promise<FixedBill> {
    const all = await allBillsFor(currentMonthKey());
    const current = all.find((b) => b.id === id);
    if (!current) throw new Error('Conta não encontrada.');
    const next: FixedBill = { ...current, ...patch };
    if (patch.name !== undefined && !next.name.trim()) throw new Error('Dê um nome para a conta.');
    if (patch.amount !== undefined && (!Number.isFinite(next.amount) || next.amount <= 0)) {
      throw new Error('O valor precisa ser maior que zero.');
    }
    if (patch.day !== undefined && (!Number.isInteger(next.day) || next.day < 1 || next.day > 31)) {
      throw new Error('O dia do vencimento precisa ser de 1 a 31.');
    }
    next.name = next.name.trim();
    next.amount = Math.round(next.amount * 100) / 100;
    if (next.paymentMethod !== 'cartao') next.cardId = undefined;
    await getRepository().upsertFixedBill(USER_ID, next);
    return next;
  }

  async deleteFixedBill(id: string): Promise<void> {
    const repo = getRepository();
    if (FIXED_BILLS_DEF.some((d) => d.id === id)) {
      // Conta do modelo: marca como excluída (não volta a aparecer).
      await repo.markFixedBillDeleted(USER_ID, id);
      return;
    }
    const overrides = await repo.listFixedBillOverrides(USER_ID);
    if (!overrides.some((b) => b.id === id)) throw new Error('Conta não encontrada.');
    await repo.deleteFixedBill(USER_ID, id);
  }

  // ── Movimentações e recorrência (camadas 1 e 2) ──

  async getTransactions(month: MonthKey): Promise<Transaction[]> {
    const repo = getRepository();
    const [rules, flags, overrides] = await Promise.all([
      repo.listRecurrenceRules(USER_ID),
      repo.listTxFlags(USER_ID),
      repo.listTxOverrides(USER_ID),
    ]);
    const ruleByKey = new Map(rules.map((r) => [r.descriptionKey, r]));
    const flagById = new Map(flags.map((f) => [f.txId, f]));
    const overrideById = new Map(overrides.map((o) => [o.id, o]));
    const out: Transaction[] = [];
    for (const tx of rawTransactionsFor(month)) {
      const ov = overrideById.get(tx.id);
      // A edição mudou a data para outro mês: o lançamento sai deste mês.
      if (ov && !ov.date.startsWith(month)) continue;
      const base = ov ?? tx;
      const rule = ruleByKey.get(normalizeDescription(base.description));
      const flag = flagById.get(tx.id);
      // A flag manual mais recente vence o override; o override vence a regra.
      const isRecurring =
        flag?.isRecurring ?? ov?.isRecurring ?? rule?.isRecurring ?? base.isRecurring ?? false;
      const isFixed = flag?.isFixed ?? ov?.isFixed ?? rule?.isFixed ?? base.isFixed ?? false;
      const recurrenceSource = flag ? 'manual' : rule ? 'learned' : undefined;
      out.push({ ...base, isRecurring, isFixed, recurrenceSource });
    }
    // Overrides cuja data entrou neste mês vindos de outro mês (a edição
    // mudou a data): o lançamento passa a aparecer aqui.
    for (const ov of overrides) {
      if (!ov.date.startsWith(month)) continue;
      if (out.some((t) => t.id === ov.id)) continue;
      const rule = ruleByKey.get(normalizeDescription(ov.description));
      const flag = flagById.get(ov.id);
      out.push({
        ...ov,
        isRecurring: flag?.isRecurring ?? ov.isRecurring ?? rule?.isRecurring ?? false,
        isFixed: flag?.isFixed ?? ov.isFixed ?? rule?.isFixed ?? false,
        recurrenceSource: flag ? 'manual' : rule ? 'learned' : undefined,
      });
    }
    // Ordem padrão da tabela: por data de lançamento, os mais recentes
    // primeiro — é a ordem em que os lançamentos chegam da Pluggy.
    out.sort(
      (a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description, 'pt-BR'),
    );
    return out;
  }

  async updateTransaction(
    id: string,
    patch: Partial<{
      description: string;
      amount: number;
      date: string;
      category: string;
      cardId: string;
      channel: PaymentMethod;
      accountLabel: string;
      type: 'DEBIT' | 'CREDIT';
      isRecurring: boolean;
      isFixed: boolean;
    }>,
  ): Promise<Transaction> {
    const month = id.split(':')[1];
    if (!/^\d{4}-\d{2}$/.test(month ?? '')) throw new Error('Movimentação não encontrada.');
    let current = (await this.getTransactions(month)).find((t) => t.id === id);
    if (!current) {
      // A edição anterior pode ter mudado a data para outro mês: o
      // lançamento não está mais no mês do id — buscar nos overrides.
      const repo = getRepository();
      const ov = (await repo.listTxOverrides(USER_ID)).find((o) => o.id === id);
      if (!ov) throw new Error('Movimentação não encontrada.');
      current = ov;
    }
    // ── Validação ──
    if (patch.description !== undefined && patch.description.trim() === '') {
      throw new Error('A descrição não pode ficar vazia.');
    }
    if (patch.amount !== undefined && (!Number.isFinite(patch.amount) || patch.amount <= 0)) {
      throw new Error('O valor precisa ser maior que zero.');
    }
    if (patch.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(patch.date)) {
      throw new Error('A data precisa estar no formato AAAA-MM-DD.');
    }
    if (patch.category !== undefined && patch.category.trim() === '') {
      throw new Error('A categoria não pode ficar vazia.');
    }
    if (patch.type !== undefined && patch.type !== 'DEBIT' && patch.type !== 'CREDIT') {
      throw new Error('O tipo precisa ser receita ou despesa.');
    }
    if (patch.channel !== undefined && !['cartao', 'pix', 'boleto', 'debito'].includes(patch.channel)) {
      throw new Error('A origem precisa ser cartão, Pix, boleto ou débito.');
    }
    const cards = await this.getCards();
    if (patch.channel === 'cartao' || (patch.channel === undefined && current.channel === 'cartao')) {
      const cardId = patch.cardId !== undefined ? patch.cardId : current.cardId;
      if (cardId && !cards.some((c) => c.id === cardId)) {
        throw new Error('Cartão não encontrado.');
      }
    }
    const updated: Transaction = {
      ...current,
      description: patch.description?.trim() ?? current.description,
      amount:
        patch.amount !== undefined ? Math.round(patch.amount * 100) / 100 : current.amount,
      date: patch.date ?? current.date,
      category: patch.category?.trim() ?? current.category,
      cardId: patch.cardId !== undefined ? patch.cardId : current.cardId,
      channel: patch.channel ?? current.channel,
      accountLabel: patch.accountLabel !== undefined ? patch.accountLabel : current.accountLabel,
      type: patch.type ?? current.type,
      isRecurring: patch.isRecurring ?? current.isRecurring ?? false,
      isFixed: patch.isFixed ?? current.isFixed ?? false,
      recurrenceSource:
        patch.isRecurring !== undefined || patch.isFixed !== undefined
          ? 'manual'
          : current.recurrenceSource,
    };
    // Cartão desmarcado: limpar o vínculo.
    if (patch.channel !== undefined && patch.channel !== 'cartao') updated.cardId = undefined;
    const repo = getRepository();
    await repo.saveTxOverride(USER_ID, updated);
    // Mudança de marcador: salvar flag e aprender a regra com a descrição
    // nova, como faz flagTransaction.
    if (patch.isRecurring !== undefined || patch.isFixed !== undefined) {
      await repo.saveTxFlag(USER_ID, {
        txId: id,
        isRecurring: updated.isRecurring,
        isFixed: updated.isFixed,
      });
      await repo.saveRecurrenceRule(USER_ID, {
        descriptionKey: normalizeDescription(updated.description),
        isRecurring: updated.isRecurring ?? false,
        isFixed: updated.isFixed ?? false,
      });
    }
    return updated;
  }

  async getRecurrenceSuggestions(month: MonthKey): Promise<RecurrenceSuggestion[]> {
    const months: MonthKey[] = [];
    for (let i = 5; i >= 0; i--) months.push(addMonths(month, -i));
    const txs: Transaction[] = [];
    for (const m of months) txs.push(...(await this.getTransactions(m)));
    const repo = getRepository();
    const [dismissed, confirmed] = await Promise.all([
      repo.listDismissedSuggestions(USER_ID),
      repo.listConfirmedSuggestions(USER_ID),
    ]);
    return detectRecurrences(txs).filter(
      (s) => !dismissed.includes(s.id) && !confirmed.includes(s.id),
    );
  }

  async flagTransaction(
    id: string,
    flags: { isRecurring?: boolean; isFixed?: boolean },
  ): Promise<Transaction> {
    const month = id.split(':')[1];
    if (!/^\d{4}-\d{2}$/.test(month ?? '')) throw new Error('Movimentação não encontrada.');
    const tx = (await this.getTransactions(month)).find((t) => t.id === id);
    if (!tx) throw new Error('Movimentação não encontrada.');
    const repo = getRepository();
    await repo.saveTxFlag(USER_ID, { txId: id, ...flags });
    // Aprende a regra: próximas movimentações com a mesma descrição já
    // chegam classificadas sozinhas.
    await repo.saveRecurrenceRule(USER_ID, {
      descriptionKey: normalizeDescription(tx.description),
      isRecurring: flags.isRecurring ?? tx.isRecurring ?? false,
      isFixed: flags.isFixed ?? tx.isFixed ?? false,
    });
    return { ...tx, ...flags, recurrenceSource: 'manual' };
  }

  async resolveSuggestion(
    id: string,
    action: 'confirm' | 'dismiss',
    kind?: 'fixed' | 'recurring',
  ): Promise<{ suggestion: RecurrenceSuggestion; bill: FixedBill | null }> {
    const repo = getRepository();
    // Regenera sem filtrar resolvidas, para achar a sugestão pelo id.
    const months: MonthKey[] = [];
    const ref = currentMonthKey();
    for (let i = 5; i >= 0; i--) months.push(addMonths(ref, -i));
    const txs: Transaction[] = [];
    for (const m of months) txs.push(...rawTransactionsFor(m));
    const suggestion = detectRecurrences(txs).find((s) => s.id === id);
    if (!suggestion) throw new Error('Sugestão não encontrada.');
    if (action === 'dismiss') {
      await repo.dismissSuggestion(USER_ID, id);
      return { suggestion, bill: null };
    }
    await repo.confirmSuggestion(USER_ID, id);
    const isFixed = kind === 'fixed';
    await repo.saveRecurrenceRule(USER_ID, {
      descriptionKey: normalizeDescription(suggestion.description),
      isRecurring: true,
      isFixed,
    });
    let bill: FixedBill | null = null;
    if (isFixed) {
      // Conta fixa: cria o registro, salvo se já existir uma conta com o
      // mesmo nome (ex.: o aluguel já é conta fixa do modelo).
      const name = suggestion.description.split('·')[0].trim();
      const existing = (await allBillsFor(ref)).find(
        (b) => normalizeDescription(b.name) === normalizeDescription(name),
      );
      if (!existing) {
        const cards = await this.getCards();
        const card = suggestion.cardId
          ? cards.find((c) => c.id === suggestion.cardId)
          : undefined;
        bill = {
          id: `bill-${normalizeDescription(name).replace(/\s+/g, '-')}`,
          name,
          detail:
            suggestion.channel === 'cartao'
              ? `Cartão · ${card?.name ?? ''}`.trim()
              : PAYMENT_METHOD_LABELS[suggestion.channel],
          day: card?.dueDay ?? 10,
          amount: suggestion.amount,
          paymentMethod: suggestion.channel,
          cardId: suggestion.cardId,
          isFixed: true,
          isRecurring: true,
          source: 'suggestion',
        };
        await repo.upsertFixedBill(USER_ID, bill);
      }
    }
    return { suggestion, bill };
  }

  async getMonthSummary(month: MonthKey): Promise<MonthSummary> {
    const cards = await this.getCards();
    const revenue = revenueFor(month);
    const getTx = (m: MonthKey) => this.getTransactions(m);
    // Faturas do ciclo que fecha no mês: o consumo do mês, por cartão.
    const cycleInvoices = await Promise.all(
      cards.map((card) => invoiceDetailFor(getTx, card, month)),
    );
    // "A pagar" do mês: só o que VENCE nele (faturas + fixas fora do cartão).
    const due = await dueTotals(getTx, month, cards, await fixedBillsFor(month));
    const totalCards = due.totalCardsDue;
    const totalFixed = due.totalFixed;
    const totalToPay = due.totalToPay;
    const projectedBalance = round2(revenue - totalToPay);
    const installments = installmentsFor(month);
    const installmentsMonthly = round2(installments.reduce((a, b) => a + b.monthlyAmount, 0));
    const installmentsOpenTotal = round2(
      installments.reduce((a, b) => a + b.remainingAmount + b.monthlyAmount, 0),
    );
    const categories = await categoriesFor(getTx, month, cards);
    const prev = addMonths(month, -1);
    const prevRevenue = revenueFor(prev);
    const delta = ((revenue - prevRevenue) / prevRevenue) * 100;
    const timeline = buildTimeline(month, revenue, due);

    return {
      month,
      label: monthLabel(month),
      revenue,
      revenueDelta: `${delta >= 0 ? '+' : ''}${delta.toFixed(1).replace('.', ',')}% vs ${monthLabel(prev).split(' ')[0].toLowerCase()}`,
      revenueDeltaUp: delta >= 0,
      totalCards,
      totalFixed,
      totalToPay,
      projectedBalance,
      balancePct: Math.round((projectedBalance / revenue) * 100),
      installmentsOpenTotal,
      installmentsMonthly,
      installmentsCount: installments.length,
      categories,
      cards: cycleInvoices.map((inv) => ({
        cardId: inv.card.id,
        invoiceTotal: inv.invoiceTotal,
        limitUsedPct: Math.min(100, Math.round((inv.invoiceTotal / inv.card.limit) * 100)),
        cycleStart: inv.cycleStart,
        cycleEnd: inv.cycleEnd,
        dueDate: inv.dueDate,
        dueMonth: inv.dueMonth,
        dueInSelectedMonth: inv.dueMonth === month,
      })),
      history: await historyFor(getTx, month, cards, revenueFor, fixedBillsFor),
      incomeDay: INCOME_DAY,
      timeline: timeline.events,
      paymentPeriods: timeline.periods,
      timelineCovers: timeline.covers,
      timelineShortfall: timeline.shortfall,
    };
  }

  async getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]> {
    const count = Math.max(1, Math.min(120, months)); // até 10 anos
    // Janela de 60 meses (5 anos), horizonte rolante, mês zero = fromMonth:
    // os 6 primeiros meses são histórico (com valor realizado) e o restante
    // é futuro (realizado `null`). Julho/2027 continua começando negativo.
    const past = Math.min(PROJECTION_PAST_MONTHS, count - 1);
    const cards = await this.getCards();
    const out: ProjectionMonth[] = [];
    for (let i = -past; i < count - past; i++) {
      const m = addMonths(fromMonth, i);
      // Comprometido do mês: faturas POR CICLO (o gasto do ciclo que fecha
      // nele) + contas fixas fora do cartão + custo anual de julho. O custo
      // recorrente do cartão não soma mais aqui: ele já está dentro das
      // faturas, via movimentações (TIM, Netflix etc.).
      let committed = 0;
      const getTx = (m: MonthKey) => this.getTransactions(m);
      const invs = await Promise.all(cards.map((card) => invoiceDetailFor(getTx, card, m)));
      for (const inv of invs) committed += inv.invoiceTotal;
      const fixed = (await fixedBillsFor(m))
        .filter((b) => b.paymentMethod !== 'cartao')
        .reduce((a, b) => a + b.amount, 0);
      // Custo anual fictício: seguro do carro + IPVA em julho (R$ 5.000).
      // Julho também tem receita menor (férias), por isso é o mês que já
      // começa negativo — é o caso que o alerta de mês negativo demonstra.
      const annual = m.endsWith('-07') ? 5000 : 0;
      committed = round2(committed + fixed + annual);
      const expectedRevenue = revenueFor(m);
      // Realizado só existe para meses passados: próximo do planejado, com
      // pequena variação determinística (±4%) para parecer um mês fechado.
      const actual =
        i < 0
          ? round2(committed * (1 + (monthSeed(`${m}:realizado`) - 0.5) * 0.08))
          : null;
      out.push({
        month: m,
        label: monthLabel(m, true),
        committed,
        actual,
        expectedRevenue,
        projectedBalance: round2(expectedRevenue - committed),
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

  // ── Versão 2 (Fase 0) — só dev (mock): os novos cadastros vivem no
  // repositório em memória e começam vazios; nada fictício é semeado. ──

  /** Cria um lançamento manual. No mock, vira override para aparecer no
   * getTransactions do mês (o mock gera as fictícias a partir das
   * constantes, não do banco). */
  async createTransaction(input: {
    description: string;
    amount: number;
    date: string;
    category: string;
    type: 'DEBIT' | 'CREDIT';
    cardId?: string;
    channel?: PaymentMethod;
    accountLabel?: string;
    isRecurring?: boolean;
    isFixed?: boolean;
  }): Promise<Transaction> {
    const description = input.description.trim();
    if (!description) throw new Error('Dê uma descrição para o lançamento.');
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('O valor precisa ser maior que zero.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw new Error('A data precisa estar no formato AAAA-MM-DD.');
    }
    const category = input.category.trim();
    if (!category) throw new Error('Informe a categoria do lançamento.');
    if (input.type !== 'DEBIT' && input.type !== 'CREDIT') {
      throw new Error('O tipo precisa ser receita ou despesa.');
    }
    if (
      input.channel !== undefined &&
      !['cartao', 'pix', 'boleto', 'debito'].includes(input.channel)
    ) {
      throw new Error('A origem precisa ser cartão, Pix, boleto ou débito.');
    }
    const tx: Transaction = {
      id: `tx-manual-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      description,
      category,
      amount: Math.round(input.amount * 100) / 100,
      date: input.date,
      type: input.type,
      status: 'POSTED',
      paymentType: 'SINGLE',
      cardId: input.channel === 'cartao' ? input.cardId : undefined,
      channel: input.channel,
      accountLabel: input.accountLabel?.trim() || undefined,
      isRecurring: input.isRecurring ?? false,
      isFixed: input.isFixed ?? false,
      recurrenceSource:
        input.isRecurring !== undefined || input.isFixed !== undefined ? 'manual' : undefined,
    };
    await getRepository().saveTxOverride(USER_ID, tx);
    return tx;
  }

  /** Saldos persistidos das contas (banco). No mock, sem contas: []. */
  async getAccounts(): Promise<AccountSummary[]> {
    const rows = await getRepository().listAccounts(USER_ID);
    return rows.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      balance: a.balance,
      currencyCode: a.currencyCode,
      itemId: a.itemId,
      pluggyId: a.pluggyId,
    }));
  }

  async getCategoryGoals(): Promise<CategoryGoal[]> {
    const rows = await getRepository().listCategoryGoals(USER_ID);
    return rows.map((g) => ({ id: g.id, category: g.category, targetAmount: g.targetAmount }));
  }

  async setCategoryGoal(category: string, targetAmount: number): Promise<CategoryGoal> {
    const name = category.trim();
    if (!name) throw new Error('Informe a categoria da meta.');
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      throw new Error('A meta precisa ser maior que zero.');
    }
    const row = await getRepository().upsertCategoryGoal(USER_ID, {
      category: name,
      targetAmount: Math.round(targetAmount * 100) / 100,
    });
    return { id: row.id, category: row.category, targetAmount: row.targetAmount };
  }

  async updateCategoryGoal(id: string, targetAmount: number): Promise<CategoryGoal> {
    const current = (await getRepository().listCategoryGoals(USER_ID)).find((g) => g.id === id);
    if (!current) throw new Error('Meta não encontrada.');
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      throw new Error('A meta precisa ser maior que zero.');
    }
    const row = await getRepository().upsertCategoryGoal(USER_ID, {
      category: current.category,
      targetAmount: Math.round(targetAmount * 100) / 100,
    });
    return { id: row.id, category: row.category, targetAmount: row.targetAmount };
  }

  async listPhysicalAssets(): Promise<PhysicalAsset[]> {
    const rows = await getRepository().listPhysicalAssets(USER_ID);
    return rows.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type as PhysicalAsset['type'],
      value: a.value,
    }));
  }

  async createPhysicalAsset(input: {
    name: string;
    type: PhysicalAsset['type'];
    value: number;
  }): Promise<PhysicalAsset> {
    const name = input.name.trim();
    if (!name) throw new Error('Dê um nome para o bem (ex.: Apartamento).');
    if (!['IMOVEL', 'VEICULO', 'OUTRO'].includes(input.type)) {
      throw new Error('O tipo precisa ser imóvel, veículo ou outro.');
    }
    if (!Number.isFinite(input.value) || input.value <= 0) {
      throw new Error('O valor precisa ser maior que zero.');
    }
    const row = await getRepository().createPhysicalAsset(USER_ID, {
      name,
      type: input.type,
      value: Math.round(input.value * 100) / 100,
    });
    return {
      id: row.id,
      name: row.name,
      type: row.type as PhysicalAsset['type'],
      value: row.value,
    };
  }

  async deletePhysicalAsset(id: string): Promise<void> {
    const all = await getRepository().listPhysicalAssets(USER_ID);
    if (!all.some((a) => a.id === id)) throw new Error('Bem não encontrado.');
    await getRepository().deletePhysicalAsset(USER_ID, id);
  }

  /** Cria um cartão manual (o mock mescla os salvos por cima dos fictícios). */
  async createCard(input: {
    name: string;
    last4: string;
    limit: number;
    closeDay: number;
    dueDay: number;
    gradient: Card['gradient'];
    variant?: string;
  }): Promise<Card> {
    const name = input.name.trim();
    if (!name) throw new Error('Dê um nome para o cartão (ex.: Nubank).');
    if (input.last4 && !/^\d{4}$/.test(input.last4)) {
      throw new Error('Os últimos 4 dígitos precisam ter 4 números.');
    }
    if (!Number.isFinite(input.limit) || input.limit <= 0) {
      throw new Error('O limite precisa ser maior que zero.');
    }
    if (!Number.isInteger(input.closeDay) || input.closeDay < 1 || input.closeDay > 31) {
      throw new Error('O dia de fechamento precisa ser de 1 a 31.');
    }
    if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) {
      throw new Error('O dia de vencimento precisa ser de 1 a 31.');
    }
    if (!['nubank', 'btg', 'xp', 'itau', 'default'].includes(input.gradient)) {
      throw new Error('Cor do cartão inválida.');
    }
    const card: Card = {
      id: `card-manual-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name,
      variant: input.variant?.trim() ?? '',
      last4: input.last4,
      gradient: input.gradient,
      limit: Math.round(input.limit * 100) / 100,
      closeDay: input.closeDay,
      dueDay: input.dueDay,
      recurringCost: 0,
    };
    await getRepository().upsertCard(USER_ID, card);
    return card;
  }

  // ── Perfil do usuário ──────────────────────────────────────────────────

  async getProfile(): Promise<UserProfile> {
    return getRepository().getProfile(USER_ID);
  }

  async updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const valid = validateProfilePatch(patch);
    return getRepository().updateProfile(USER_ID, valid);
  }
}
