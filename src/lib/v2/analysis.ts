/**
 * Cálculos da Análise e do Fluxo de Caixa (Fase 5 do porto v2) — funções
 * puras sobre os dados reais da API, compartilhadas pela aba Análise
 * (AnalysisV2), pelo deck de 6 slides (AnalysisDeck) e pelo Fluxo de
 * Caixa (CashFlowV2).
 *
 * Zero dados fictícios: todo número vem de GET /api/dashboard (summary +
 * projection) e GET /api/transactions, ou é derivado deles. Em especial:
 * - a projeção é `projection[]` da API (`committed`, `actual` só em meses
 *   passados, `expectedRevenue`, `projectedBalance`, `startsNegative`);
 *   nunca a série senoidal falsa `projSeries60()` da prévia;
 * - um mês só aparece como negativo quando `startsNegative` é true;
 * - o "total previsto" do Ritmo é a soma das metas reais por categoria
 *   (GET /api/category-goals); sem metas, não há comparação — o cartão
 *   diz isso, em vez de inventar um previsto.
 *
 * O modelo de cobrança é o de src/lib/billing.ts (fatura = gastos do
 * ciclo por closeDay; "a pagar" = faturas que vencem no mês + fixas fora
 * do cartão); aqui só se lê o que a API já calculou.
 */
import { addMonths, currentMonthKey, monthShort, parseMonthKey } from '@/lib/month';
import type {
  AccountSummary,
  CategoryGoal,
  MonthSummary,
  PhysicalAsset,
  ProjectionMonth,
  Transaction,
} from '@/lib/types';

/** Hoje, em ISO local ('YYYY-MM-DD') — sem depender de fuso do servidor. */
export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysInMonthOf(month: string): number {
  const { year, monthIndex0 } = parseMonthKey(month);
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export type MonthRelation = 'past' | 'current' | 'future';

/** Relação do mês selecionado com o mês vigente. */
export function monthRelation(month: string): MonthRelation {
  const cur = currentMonthKey();
  if (month < cur) return 'past';
  if (month > cur) return 'future';
  return 'current';
}

/** "dez/26" a partir de uma chave de mês. */
export function monthAbbr(key: string): string {
  const [y] = key.split('-');
  return `${monthShort(key).toLowerCase()}/${y.slice(2)}`;
}

// ── Ritmo de gastos ─────────────────────────────────────────────────────

/**
 * Ritmo de gastos do mês selecionado.
 *
 * - Gasto "até aqui" = soma dos débitos lançados no mês até hoje (no mês
 *   vigente); no mês passado, todos os débitos do mês; no mês futuro, 0.
 * - Média diária = gasto até aqui ÷ dias decorridos.
 * - Projeção de fim de mês = média diária × dias do mês (no mês passado
 *   é o total real; no futuro, 0 — ainda não há gasto para projetar).
 * - Previsto total = soma das metas reais por categoria. Sem metas, a
 *   comparação acima/abaixo não existe (`hasGoals` false).
 */
export interface Ritmo {
  relation: MonthRelation;
  daysInMonth: number;
  elapsed: number;
  spentSoFar: number;
  dailyAvg: number;
  projectedEnd: number;
  previstoTotal: number;
  hasGoals: boolean;
  over: boolean;
  diff: number;
}

export function computeRitmo(
  transactions: Transaction[],
  month: string,
  goals: CategoryGoal[],
): Ritmo {
  const relation = monthRelation(month);
  const daysInMonth = daysInMonthOf(month);
  const today = todayISO();
  const elapsed =
    relation === 'current' ? Number(today.slice(8, 10)) : relation === 'past' ? daysInMonth : 0;

  const debits = transactions.filter((t) => t.type === 'DEBIT');
  const spentSoFar =
    relation === 'future'
      ? 0
      : relation === 'current'
        ? debits.filter((t) => t.date.slice(0, 10) <= today).reduce((s, t) => s + t.amount, 0)
        : debits.reduce((s, t) => s + t.amount, 0);

  const dailyAvg = elapsed > 0 ? spentSoFar / elapsed : 0;
  const projectedEnd = Math.round(dailyAvg * daysInMonth * 100) / 100;
  const previstoTotal = goals.reduce((s, g) => s + g.targetAmount, 0);
  const hasGoals = previstoTotal > 0;
  const over = hasGoals && projectedEnd > previstoTotal;
  const diff = Math.round(Math.abs(projectedEnd - previstoTotal) * 100) / 100;
  return { relation, daysInMonth, elapsed, spentSoFar, dailyAvg, projectedEnd, previstoTotal, hasGoals, over, diff };
}

/** Meta real da categoria (por nome), se existir. */
export function goalForCategory(goals: CategoryGoal[], categoryName: string): number | null {
  const g = goals.find(
    (x) => x.category.trim().toLowerCase() === categoryName.trim().toLowerCase(),
  );
  return g ? g.targetAmount : null;
}

// ── Maiores gastos ───────────────────────────────────────────────────────

/** Os N maiores débitos do mês, do maior para o menor. */
export function topSpending(transactions: Transaction[], n: number): Transaction[] {
  return transactions
    .filter((t) => t.type === 'DEBIT')
    .sort((a, b) => b.amount - a.amount)
    .slice(0, n);
}

/** Rótulo da origem de um lançamento: cartão ou conta. */
export function txOriginLabel(t: Transaction, cardNameById: Map<string, string>): string {
  if (t.cardId) return cardNameById.get(t.cardId) ?? t.accountLabel ?? 'Cartão';
  return t.accountLabel ?? 'Sem cartão ou conta';
}

// ── O que ainda vem ──────────────────────────────────────────────────────

export interface UpcomingItem {
  id: string;
  day: number;
  label: string;
  detail: string;
  amount: number;
}

/**
 * Vencimentos que ainda vêm no mês, da linha do tempo do summary
 * (faturas + contas fixas + débitos de conta, já ordenadas). No mês vigente, só os eventos
 * depois de hoje; no mês futuro, todos; no mês passado, nenhum (o mês
 * já fechou).
 */
export function upcomingFromTimeline(
  summary: MonthSummary | undefined,
  month: string,
): { items: UpcomingItem[]; total: number; relation: MonthRelation } {
  const relation = monthRelation(month);
  const today = todayISO();
  const events = (summary?.timeline ?? []).filter((e) => e.kind !== 'income');
  const upcoming =
    relation === 'past'
      ? []
      : relation === 'current'
        ? events.filter((e) => e.date > today)
        : events;
  const items: UpcomingItem[] = upcoming.map((e) => ({
    id: e.id,
    day: e.day,
    label: e.label,
    detail: e.detail ?? '',
    amount: Math.abs(e.amount),
  }));
  const total = items.reduce((s, i) => s + i.amount, 0);
  return { items, total, relation };
}

// ── Patrimônio ───────────────────────────────────────────────────────────

export interface Wealth {
  /** Soma das contas em BRL não-investimento (saldo de hoje). Contas
   *  INVESTMENT entram SOMENTE em `investments` (item 6) — nunca aqui. */
  balanceBRL: number;
  /** Soma das contas de investimento. */
  investments: number;
  /** Soma dos bens físicos cadastrados. */
  physicalTotal: number;
  /** Mesma definição do Patrimônio total da Home (Fase 1). */
  total: number;
}

export function computeWealth(accounts: AccountSummary[], physicalAssets: PhysicalAsset[]): Wealth {
  // Saldo em contas: SÓ contas BRL não-investimento. Contas INVESTMENT
  // entram SOMENTE em `investments` (decisão do usuário, 2026-12-10,
  // item 6) — somá-las aqui dobraria o valor no total do Patrimônio.
  // Contas em USD não entram em nenhum total (item 4) — somar um saldo
  // em dólar como se fosse real seria número inventado.
  const balanceBRL = accounts
    .filter((a) => a.type !== 'INVESTMENT' && (a.currencyCode || 'BRL') === 'BRL')
    .reduce((s, a) => s + a.balance, 0);
  // Investimentos: só contas INVESTMENT em BRL.
  const investments = accounts
    .filter((a) => a.type === 'INVESTMENT' && (a.currencyCode || 'BRL') === 'BRL')
    .reduce((s, a) => s + a.balance, 0);
  const physicalTotal = physicalAssets.reduce((s, a) => s + a.value, 0);
  return { balanceBRL, investments, physicalTotal, total: balanceBRL + investments + physicalTotal };
}

// ── Projeção ─────────────────────────────────────────────────────────────

/**
 * A projeção a partir do mês de referência (a API devolve ~6 meses de
 * histórico antes dele, com `actual`; o Fluxo de Caixa e o deck olham
 * do mês zero em diante).
 */
export function futureProjection(projection: ProjectionMonth[], month: string): ProjectionMonth[] {
  return projection.filter((p) => p.month >= month);
}

/** Primeiro mês do horizonte que já começa negativo (só dados reais). */
export function firstNegativeMonth(slice: ProjectionMonth[]): ProjectionMonth | undefined {
  return slice.find((p) => p.startsNegative);
}

/** Rótulo "dezembro de 2026" de uma chave de mês. */
export function monthLabelLong(key: string): string {
  const { year, monthIndex0 } = parseMonthKey(key);
  const names = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];
  return `${names[monthIndex0]} de ${year}`;
}

/** Chave do mês seguinte a `key`, `n` vezes. */
export function monthAfter(key: string, n: number): string {
  return addMonths(key, n);
}
