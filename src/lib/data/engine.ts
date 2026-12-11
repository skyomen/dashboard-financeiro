/**
 * Motor de cálculo puro do Settle (rodada 3, entrega 1 — 2026-12-11).
 *
 * Antes, cada método do provedor recarregava o banco: o carregamento da
 * Home disparava 7 rotas e, somadas, ~1.629 chamadas ao repositório
 * (medição local com repo em memória instrumentado, 2 cartões/280
 * lançamentos; ~1.711 consultas Prisma, pois listFixedBills faz 2) —
 * com connection_limit=1 por instância e limite 10 da role, isso
 * enfileirava até estourar (timeouts de 300s em /api/dashboard).
 *
 * Agora o provedor carrega o dataset base UMA vez (uma consulta por
 * tabela, intervalo limitado) e este motor calcula summary, faturas,
 * categorias, timeline, checklist, histórico e projeção em memória.
 * Todas as telas derivam da MESMA definição de "a pagar no mês":
 *
 *   Total a pagar(M) = faturas vencendo em M
 *                    + contas fixas fora do cartão vencendo em M
 *                    + débitos de conta/órfãos vencendo em M
 *
 * e o `committed` da projeção (Fluxo de Caixa e "Comprometido 6 meses"
 * de Parcelas) é exatamente esse total, mês a mês.
 *
 * Vencimento de débito fora do cartão (modelo do Meykson: gasto do mês
 * pago no mês seguinte):
 *   - conta manual com dia fixo (dueDay 1–31): esse dia no mês seguinte
 *     ao lançamento, com clamp no fim do mês;
 *   - conta manual "na hora", conta conectada e órfão legado (sem
 *     cartão nem conta): a própria data do lançamento — nunca um
 *     vencimento futuro inventado.
 *
 * Conta manual sem migração: o cadastro vive na tabela `accounts`
 * (pluggyId NULL, type BANK, balance = saldo inicial) e o tipo/dia de
 * pagamento são codificados no `subtype`:
 *   MANUAL|kind=corrente|dueDay=10   (dueDay=0 = na hora)
 * Trade-off documentado no plano (§8.3): sem colunas próprias, a
 * ligação lançamento↔conta continua sendo pelo nome (accountLabel),
 * por isso nome de conta duplicado é rejeitado na criação.
 */
import type {
  AccountSummary,
  Card,
  CategoryGoal,
  CategorySpend,
  ClosingChecklistItem,
  DescriptionHint,
  FixedBill,
  HistoryPoint,
  Installment,
  InstallmentDef,
  MonthKey,
  MonthSummary,
  MonthTimelineEvent,
  PaymentPeriod,
  InvestmentPosition,
  PhysicalAsset,
  ProjectionMonth,
  Transaction,
} from '@/lib/types';
import { isManualTransactionId, PAYMENT_METHOD_LABELS } from '@/lib/types';
import { addMonths, formatBRL, monthLabel, monthShort, parseMonthKey } from '@/lib/month';
import {
  clampDay,
  cycleRange,
  daysInMonth,
  dueDateForInvoice,
  invoiceMonthDueIn,
  invoiceMonthForDate,
  isoDate,
} from '@/lib/billing';
import { installmentInMonth } from '@/lib/db/repository';
import { cardLimitView } from '@/lib/card-limits';
import type { RecurrenceRule, TxFlag } from '@/lib/db/repository';
import { normalizeDescription } from '@/lib/data/recurrence';
import {
  canonicalCategory,
  isLearnableDescriptionKey,
  PENDING_CATEGORY,
  resolveCategory,
} from '@/lib/categories';

export const round2 = (n: number) => Math.round(n * 100) / 100;
/** Dia do mês em que a receita é recebida (dia 5: paga os vencimentos). */
export const INCOME_DAY = 5;
/** Meses de histórico no início da janela de projeção. */
export const PROJECTION_PAST_MONTHS = 6;

/** Cores padrão por categoria (fallback; as do banco vencem). */
export const CATEGORY_COLORS: { name: string; color: string }[] = [
  { name: 'Moradia', color: '#f2b84b' },
  { name: 'Mercado', color: '#4ade9e' },
  { name: 'Alimentação', color: '#56b6e8' },
  { name: 'Transporte', color: '#60a5fa' },
  { name: 'Assinaturas', color: '#a78bfa' },
  { name: 'Saúde', color: '#34d399' },
  { name: 'Lazer', color: '#f2a06b' },
  { name: 'Educação', color: '#facc15' },
  { name: 'Compras', color: '#f472b6' },
  { name: 'Viagem', color: '#38bdf8' },
  { name: 'Outros', color: '#9ca3af' },
  { name: 'Receita', color: '#2ee6a8' },
  // Estado pendente (tarefa 7): cinza/âmbar discreto, não é categoria.
  { name: PENDING_CATEGORY, color: '#f59e0b' },
  // Agregados do motor (não selecionáveis): parcelas sem transação e
  // fixas fora do cartão, que não têm categoria própria.
  { name: 'Compras parceladas', color: '#f472b6' },
  { name: 'Contas fixas', color: '#f2b84b' },
  { name: 'Casa', color: '#f2b84b' },
];

// ── Conta manual: codificação no subtype (sem migração) ─────────────────

export type ManualAccountKind = 'corrente' | 'poupanca' | 'carteira';

export function encodeManualSubtype(kind: ManualAccountKind, dueDay: number): string {
  return `MANUAL|kind=${kind}|dueDay=${dueDay}`;
}

export function parseManualSubtype(
  subtype: string | undefined,
): { kind: ManualAccountKind; dueDay: number } | null {
  if (!subtype || !subtype.startsWith('MANUAL|')) return null;
  const parts = Object.fromEntries(
    subtype
      .split('|')
      .slice(1)
      .map((kv) => {
        const i = kv.indexOf('=');
        return i > 0 ? [kv.slice(0, i), kv.slice(i + 1)] : [kv, ''];
      }),
  );
  const kind = (['corrente', 'poupanca', 'carteira'].includes(parts.kind)
    ? parts.kind
    : 'corrente') as ManualAccountKind;
  const dueDayRaw = Number(parts.dueDay);
  const dueDay =
    Number.isInteger(dueDayRaw) && dueDayRaw >= 0 && dueDayRaw <= 31 ? dueDayRaw : 0;
  return { kind, dueDay };
}

/** Enriquece a conta crua do banco com manual/kind/dueDay (sem derivar saldo). */
export function decorateAccount(a: AccountSummary): AccountSummary {
  const manual = parseManualSubtype(a.subtype);
  if (!manual) return { ...a, manual: false };
  return {
    ...a,
    manual: true,
    accountKind: manual.kind,
    dueDay: manual.dueDay,
    initialBalance: a.balance,
  };
}

// ── Dataset base (carregado uma vez pelo provedor) ──────────────────────

export interface FinanceDataset {
  cards: Card[];
  /** Contas cruas (manual: balance = saldo inicial; conectada: saldo do sync). */
  accounts: AccountSummary[];
  /** Lançamentos já mesclados (base + override + regra + flag) do intervalo. */
  transactions: Transaction[];
  installmentDefs: InstallmentDef[];
  /** Todas as contas fixas/recorrentes (paid = pago no mês selecionado). */
  fixedBills: FixedBill[];
  /** Receita registrada por mês (tabela revenues), sem os créditos manuais. */
  revenues: Map<MonthKey, number>;
  categoryColors: Map<string, string>;
  pluggyItems: { status: string; connectorName?: string }[];
  /** Ids de fixas pagas no mês selecionado. */
  paidFixedIds: string[];
  goals: CategoryGoal[];
  physicalAssets: PhysicalAsset[];
  /** Posições contáveis (tarefa 11); vazio fora do bootstrap. */
  investmentPositions: InvestmentPosition[];
  dismissedSuggestions: string[];
  confirmedSuggestions: string[];
}

export function accountsByName(ds: FinanceDataset): Map<string, AccountSummary> {
  const map = new Map<string, AccountSummary>();
  for (const a of ds.accounts) map.set(a.name, decorateAccount(a));
  return map;
}

/**
 * Mescla base + override + regra aprendida + flag manual.
 * Precedência: flag manual > override/edição manual > regra aprendida > base.
 * (Antes, no provedor de banco, `tx.isRecurring ?? regra` fazia o `false`
 * gravado vencer a regra aprendida — a regra nunca classificava nada.)
 */
export function mergeTransactions(
  base: Transaction[],
  rules: RecurrenceRule[],
  flags: TxFlag[],
  overrides: Transaction[],
): Transaction[] {
  const ruleByKey = new Map(rules.map((r) => [r.descriptionKey, r]));
  const flagById = new Map(flags.map((f) => [f.txId, f]));
  const overrideById = new Map(overrides.map((o) => [o.id, o]));
  // Aprendizado derivado das escolhas dele (tarefa 7): cada override
  // com categoria padrão ensina descrição→categoria para os iguais.
  // Funciona mesmo antes da migração da coluna category em
  // recurrence_rules; a regra explícita (coluna) tem prioridade.
  // Descrição genérica ("Pix", "Pagamento") nunca ensina.
  const learnedFromOverrides = new Map<string, string>();
  for (const ov of overrides) {
    const canon = canonicalCategory(ov.category);
    if (!canon) continue;
    const key = normalizeDescription(ov.description);
    if (isLearnableDescriptionKey(key) && !learnedFromOverrides.has(key)) {
      learnedFromOverrides.set(key, canon);
    }
  }
  const apply = (
    tx: Transaction,
    isOverride: boolean,
    baseTx?: Transaction,
  ): Transaction => {
    const key = normalizeDescription(tx.description);
    const rule = ruleByKey.get(key);
    const flag = flagById.get(tx.id);
    const manual = isOverride || tx.recurrenceSource === 'manual';
    const isRecurring =
      flag?.isRecurring ?? (manual ? tx.isRecurring : rule?.isRecurring ?? tx.isRecurring) ?? false;
    const isFixed =
      flag?.isFixed ?? (manual ? tx.isFixed : rule?.isFixed ?? tx.isFixed) ?? false;
    const recurrenceSource = flag ? 'manual' : rule && !manual ? 'learned' : tx.recurrenceSource;
    // Origem (excluível ou não): a linha base manda quando existe — o
    // override de um importado continua importado. Sem base no
    // intervalo, vale a origem do próprio override, derivada do id.
    const originManual = baseTx?.manual ?? tx.manual ?? isManualTransactionId(tx.id);
    // Categoria (tarefa 7): escolha manual (override canônico) > regra
    // aprendida (coluna ou derivada dos overrides) > correspondência
    // clara do rótulo do banco > fila "A categorizar". Lançamento
    // manual criado no app já nasce com categoria padrão validada no
    // servidor — a dele vale como escolha manual mesmo sem override.
    const rawBank = baseTx ? baseTx.category : isOverride ? undefined : tx.category;
    const resolved = resolveCategory({
      manualCategory: isOverride || originManual ? tx.category : undefined,
      learnedCategory: rule?.category ?? learnedFromOverrides.get(key),
      bankCategory: rawBank,
    });
    return {
      ...tx,
      isRecurring,
      isFixed,
      recurrenceSource,
      manual: originManual,
      category: resolved.category,
      categoryPending: resolved.pending,
      bankCategory:
        resolved.pending && rawBank && rawBank !== PENDING_CATEGORY ? rawBank : undefined,
    };
  };
  const out: Transaction[] = [];
  const seen = new Set<string>();
  for (const tx of base) {
    const ov = overrideById.get(tx.id);
    out.push(apply(ov ?? tx, Boolean(ov), tx));
    seen.add(tx.id);
  }
  // Overrides sem base no intervalo (a edição moveu a data para cá, ou a
  // base é antiga): entram com a versão editada; os filtros por data de
  // cada cálculo decidem onde contam.
  for (const ov of overrides) {
    if (!seen.has(ov.id)) out.push(apply(ov, true));
  }
  out.sort(
    (a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description, 'pt-BR'),
  );
  return out;
}

// ── Vencimento de débito fora do cartão ─────────────────────────────────

/** true quando o débito é de conta/órfão (não entra em fatura de cartão). */
export function isAccountDebit(tx: Transaction): boolean {
  return tx.type === 'DEBIT' && !tx.cardId;
}

/**
 * Data de vencimento ('YYYY-MM-DD') de um débito fora do cartão, ou null
 * quando não é débito de conta (cartão ou crédito).
 * Conta manual com dia fixo: dia fixo do mês seguinte (clamp).
 * Na hora / conectada / órfão / rótulo desconhecido: data do lançamento.
 */
export function accountDebitDueDate(
  tx: Transaction,
  byName: Map<string, AccountSummary>,
): string | null {
  if (!isAccountDebit(tx)) return null;
  const account = tx.accountLabel ? byName.get(tx.accountLabel) : undefined;
  const dueDay = account?.manual ? account.dueDay ?? 0 : 0;
  if (dueDay > 0) {
    const dueMonth = addMonths(tx.date.slice(0, 7), 1);
    const { year, monthIndex0 } = parseMonthKey(dueMonth);
    const day = clampDay(dueDay, year, monthIndex0);
    return `${dueMonth}-${String(day).padStart(2, '0')}`;
  }
  return tx.date.slice(0, 10);
}

/** Débitos de conta/órfãos vencendo no mês, com a data de vencimento. */
export function accountDebitsDueIn(
  ds: FinanceDataset,
  month: MonthKey,
): { tx: Transaction; dueDate: string }[] {
  const byName = accountsByName(ds);
  const out: { tx: Transaction; dueDate: string }[] = [];
  for (const tx of ds.transactions) {
    const dueDate = accountDebitDueDate(tx, byName);
    if (dueDate && dueDate.startsWith(month)) out.push({ tx, dueDate });
  }
  return out;
}

// ── Faturas e parcelas ──────────────────────────────────────────────────

export interface InvoiceDetail {
  card: Card;
  invoiceTotal: number;
  txTotal: number;
  /** Parcelas da definição que NÃO têm transação correspondente no ciclo
   * (quando a transação da parcela já está no ciclo, ela já conta no
   * txTotal — somar a definição também contaria duas vezes; o sync da
   * Pluggy cria a definição a partir da própria transação). */
  instTotal: number;
  cycleStart: string;
  cycleEnd: string;
  dueDate: string;
  dueMonth: MonthKey;
}

/** Quanto deste parcelamento cai na fatura do mês (pela data da cobrança). */
export function installmentAmountInInvoice(
  card: Card,
  def: InstallmentDef,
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

/** A transação é a parcela desta definição? (mesmo cartão, mesma
 * descrição normalizada e mesmo total de parcelas, quando informado). */
function isInstallmentTxOf(tx: Transaction, def: InstallmentDef): boolean {
  if (tx.cardId !== def.cardId || tx.type !== 'DEBIT') return false;
  if (tx.paymentType !== 'INSTALLMENT' && !tx.totalInstallments) return false;
  if (tx.totalInstallments && tx.totalInstallments !== def.total) return false;
  return normalizeDescription(tx.description) === normalizeDescription(def.name);
}

/** Fatura do ciclo que fecha no mês: gastos do ciclo + parcelas do ciclo
 * sem transação correspondente. */
export function invoiceDetail(
  ds: FinanceDataset,
  card: Card,
  invoiceMonth: MonthKey,
): InvoiceDetail {
  const { start, end } = cycleRange(card, invoiceMonth);
  const cycleTxs = ds.transactions.filter(
    (tx) => tx.cardId === card.id && tx.type === 'DEBIT' && tx.date >= start && tx.date <= end,
  );
  const txTotal = round2(cycleTxs.reduce((a, tx) => a + tx.amount, 0));
  let instTotal = 0;
  for (const def of ds.installmentDefs) {
    if (def.cardId !== card.id) continue;
    const amount = installmentAmountInInvoice(card, def, invoiceMonth);
    if (amount <= 0) continue;
    // Parcela já lançada como transação neste ciclo: já está no txTotal.
    if (cycleTxs.some((tx) => isInstallmentTxOf(tx, def))) continue;
    instTotal += amount;
  }
  const due = dueDateForInvoice(card, invoiceMonth);
  return {
    card,
    invoiceTotal: round2(txTotal + instTotal),
    txTotal,
    instTotal: round2(instTotal),
    cycleStart: start,
    cycleEnd: end,
    dueDate: isoDate(due),
    dueMonth: isoDate(due).slice(0, 7),
  };
}

export function installmentsForMonth(ds: FinanceDataset, month: MonthKey): Installment[] {
  const out: Installment[] = [];
  for (const def of ds.installmentDefs) {
    const view = installmentInMonth(def, month);
    if (view) out.push(view);
  }
  return out;
}

// ── Totais do mês (a definição única) ───────────────────────────────────

export interface DueTotals {
  invoicesDue: InvoiceDetail[];
  totalCardsDue: number;
  /** Fixas fora do cartão (as pagas no cartão já estão na fatura). */
  fixed: FixedBill[];
  totalFixed: number;
  accountDebits: { tx: Transaction; dueDate: string }[];
  totalAccount: number;
  totalToPay: number;
}

/** Tudo que vence no mês: faturas + fixas fora do cartão + débitos de
 * conta/órfãos. É o Total a pagar da Home e o committed da projeção. */
export function dueTotals(ds: FinanceDataset, month: MonthKey): DueTotals {
  const invoicesDue = ds.cards.map((card) =>
    invoiceDetail(ds, card, invoiceMonthDueIn(card, month)),
  );
  const totalCardsDue = round2(invoicesDue.reduce((a, i) => a + i.invoiceTotal, 0));
  const fixed = ds.fixedBills.filter((b) => b.isFixed && b.paymentMethod !== 'cartao');
  const totalFixed = round2(fixed.reduce((a, b) => a + b.amount, 0));
  const accountDebits = accountDebitsDueIn(ds, month);
  const totalAccount = round2(accountDebits.reduce((a, d) => a + d.tx.amount, 0));
  return {
    invoicesDue,
    totalCardsDue,
    fixed,
    totalFixed,
    accountDebits,
    totalAccount,
    totalToPay: round2(totalCardsDue + totalFixed + totalAccount),
  };
}

/**
 * Receita do mês: tabela revenues (sync da Pluggy agrega créditos de
 * contas conectadas) + créditos lançados em conta manual ou órfãos
 * (esses não passam pelo sync; sem somá-los, uma receita manual não
 * aparecia na Home). Crédito de conta conectada NÃO soma de novo.
 */
export function revenueForMonth(ds: FinanceDataset, month: MonthKey): number {
  const byName = accountsByName(ds);
  let extra = 0;
  for (const tx of ds.transactions) {
    if (tx.type !== 'CREDIT' || tx.cardId || !tx.date.startsWith(month)) continue;
    const account = tx.accountLabel ? byName.get(tx.accountLabel) : undefined;
    if (!tx.accountLabel || account?.manual) extra += tx.amount;
  }
  return round2((ds.revenues.get(month) ?? 0) + extra);
}

// ── Categorias e gasto do mês ───────────────────────────────────────────

export interface CategoryResult {
  categories: CategorySpend[];
  spendTotal: number;
  spendOneOff: number;
}

/**
 * Gasto por categoria do mês, na mesma base do "Gasto este mês":
 * débitos de cartão no ciclo que fecha no mês + débitos de conta/órfão
 * lançados no mês + fixas fora do cartão (agrupadas em "Contas fixas",
 * pois a fixa não tem categoria própria) + parcelas sem transação
 * correspondente ("Compras parceladas"). Fixa paga no cartão não entra
 * de novo; parcela com transação já está no débito do cartão.
 */
export function categoriesFor(ds: FinanceDataset, month: MonthKey): CategoryResult {
  const byCat = new Map<string, number>();
  let spendTotal = 0;
  let spendOneOff = 0;
  const add = (category: string, amount: number, oneOff: boolean) => {
    byCat.set(category, round2((byCat.get(category) ?? 0) + amount));
    spendTotal = round2(spendTotal + amount);
    if (oneOff) spendOneOff = round2(spendOneOff + amount);
  };
  const isOneOff = (tx: Transaction) =>
    !tx.isRecurring && !tx.isFixed && tx.paymentType !== 'INSTALLMENT' && !tx.totalInstallments;

  for (const card of ds.cards) {
    const { start, end } = cycleRange(card, month);
    const cycleTxs = ds.transactions.filter(
      (tx) => tx.cardId === card.id && tx.type === 'DEBIT' && tx.date >= start && tx.date <= end,
    );
    for (const tx of cycleTxs) add(tx.category, tx.amount, isOneOff(tx));
    let instTotal = 0;
    for (const def of ds.installmentDefs) {
      if (def.cardId !== card.id) continue;
      const amount = installmentAmountInInvoice(card, def, month);
      if (amount <= 0) continue;
      if (cycleTxs.some((tx) => isInstallmentTxOf(tx, def))) continue;
      instTotal += amount;
    }
    if (instTotal > 0) add('Compras parceladas', round2(instTotal), false);
  }
  for (const tx of ds.transactions) {
    if (!isAccountDebit(tx) || !tx.date.startsWith(month)) continue;
    add(tx.category, tx.amount, isOneOff(tx));
  }
  const fixedTotal = round2(
    ds.fixedBills
      .filter((b) => b.isFixed && b.paymentMethod !== 'cartao')
      .reduce((a, b) => a + b.amount, 0),
  );
  if (fixedTotal > 0) add('Contas fixas', fixedTotal, false);

  const categories = [...byCat.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], i) => ({
      categoryId: `cat-${i}`,
      name,
      color: ds.categoryColors.get(name) ?? '#56b6e8',
      amount,
    }));
  return { categories, spendTotal, spendOneOff };
}

// ── Linha do tempo de vencimentos ───────────────────────────────────────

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
    ...due.invoicesDue
      .filter((inv) => inv.invoiceTotal > 0)
      .map((inv) => ({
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
      day: Math.min(b.day, daysInMonth(year, monthIndex0)),
      date: `${month}-${String(Math.min(b.day, daysInMonth(year, monthIndex0))).padStart(2, '0')}`,
      kind: 'bill' as const,
      label: b.name,
      detail: b.detail,
      amount: -b.amount,
    })),
  ];
  // Débitos de conta/órfãos agrupados por vencimento + conta: um Pix
  // avulso aparece com a própria descrição; vários no mesmo dia/conta
  // viram uma linha só, para a timeline não inundar.
  const groups = new Map<string, { dueDate: string; label: string; txs: Transaction[] }>();
  for (const { tx, dueDate } of due.accountDebits) {
    const origin = tx.accountLabel ?? 'Sem cartão ou conta';
    const key = `${dueDate}|${origin}`;
    const g = groups.get(key) ?? { dueDate, label: origin, txs: [] };
    g.txs.push(tx);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const total = round2(g.txs.reduce((a, tx) => a + tx.amount, 0));
    const single = g.txs.length === 1 ? g.txs[0] : null;
    raw.push({
      id: `acc:${g.dueDate}:${g.label}`,
      day: Number(g.dueDate.split('-')[2]),
      date: g.dueDate,
      kind: 'account',
      label: single ? single.description : `${g.txs.length} débitos · ${g.label}`,
      detail: single
        ? single.accountLabel
          ? `${PAYMENT_METHOD_LABELS[single.channel ?? 'debito']} · ${single.accountLabel}`
          : 'Sem cartão ou conta'
        : g.label,
      amount: -total,
    });
  }
  const kindOrder = { income: 0, invoice: 1, bill: 2, account: 3 };
  raw.sort(
    (a, b) =>
      a.day - b.day || kindOrder[a.kind] - kindOrder[b.kind] || a.label.localeCompare(b.label, 'pt-BR'),
  );
  let balance = 0;
  const events: MonthTimelineEvent[] = raw.map((e) => {
    balance = round2(balance + e.amount);
    return { ...e, balanceAfter: balance };
  });
  const covers = balance >= 0;
  const shortfall = covers ? 0 : round2(-balance);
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
      label:
        startDay === endDay
          ? `dia ${startDay} de ${monthName}`
          : `${startDay} a ${endDay} de ${monthName}`,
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

// ── Resumo, histórico, projeção, checklist ──────────────────────────────

export function historyFor(ds: FinanceDataset, month: MonthKey): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(month, -i);
    points.push({
      month: m,
      label: monthShort(m),
      revenue: revenueForMonth(ds, m),
      expense: dueTotals(ds, m).totalToPay,
    });
  }
  return points;
}

export function summaryFor(ds: FinanceDataset, month: MonthKey): MonthSummary {
  const revenue = revenueForMonth(ds, month);
  const cycleInvoices = ds.cards.map((card) => invoiceDetail(ds, card, month));
  const due = dueTotals(ds, month);
  const projectedBalance = round2(revenue - due.totalToPay);
  const installments = installmentsForMonth(ds, month);
  const installmentsMonthly = round2(installments.reduce((a, b) => a + b.monthlyAmount, 0));
  const installmentsOpenTotal = round2(
    installments.reduce((a, b) => a + b.remainingAmount + b.monthlyAmount, 0),
  );
  const { categories, spendTotal, spendOneOff } = categoriesFor(ds, month);
  const prev = addMonths(month, -1);
  const prevRevenue = revenueForMonth(ds, prev);
  const prevLabel = monthLabel(prev).split(' ')[0].toLowerCase();
  const delta = prevRevenue > 0 ? ((revenue - prevRevenue) / prevRevenue) * 100 : 0;
  const revenueDelta =
    prevRevenue > 0
      ? `${delta >= 0 ? '+' : ''}${delta.toFixed(1).replace('.', ',')}% vs ${prevLabel}`
      : revenue > 0
        ? `sem base em ${prevLabel}`
        : 'sem receita registrada';
  const timeline = buildTimeline(month, revenue, due);
  return {
    month,
    label: monthLabel(month),
    revenue,
    revenueDelta,
    revenueDeltaUp: revenue >= prevRevenue,
    totalCards: due.totalCardsDue,
    totalFixed: due.totalFixed,
    totalAccount: due.totalAccount,
    totalToPay: due.totalToPay,
    spendTotal,
    spendOneOff,
    projectedBalance,
    balancePct: revenue > 0 ? Math.round((projectedBalance / revenue) * 100) : 0,
    installmentsOpenTotal,
    installmentsMonthly,
    installmentsCount: installments.length,
    categories,
    cards: cycleInvoices.map((inv) => {
      // Limite: mesma visão da lista/detalhe/anel (cardLimitView).
      // Conectado: consumido real do banco sobre o limite AJUSTADO
      // (teto real de uso) — não a fatura do mês sobre o total, que
      // não fechava consumido+disponível. Manual: fatura ÷ limite.
      const account = ds.accounts.find((a) => a.pluggyId && a.pluggyId === inv.card.id);
      const view = cardLimitView({
        limit: inv.card.limit,
        totalLimit: inv.card.totalLimit,
        adjustedLimit: inv.card.adjustedLimit,
        usedLimit: inv.card.usedLimit,
        availableLimit: inv.card.availableLimit,
        connectedBalance: account?.balance,
        invoiceTotal: inv.invoiceTotal,
      });
      return {
        cardId: inv.card.id,
        invoiceTotal: inv.invoiceTotal,
        limitUsedPct: Math.min(100, view.pct),
        usedLimit: view.used,
        availableLimit: view.available,
        cycleStart: inv.cycleStart,
        cycleEnd: inv.cycleEnd,
        dueDate: inv.dueDate,
        dueMonth: inv.dueMonth,
        dueInSelectedMonth: inv.dueMonth === month,
      };
    }),
    history: historyFor(ds, month),
    incomeDay: INCOME_DAY,
    timeline: timeline.events,
    paymentPeriods: timeline.periods,
    timelineCovers: timeline.covers,
    timelineShortfall: timeline.shortfall,
  };
}

/**
 * Projeção: committed(M) é EXATAMENTE o Total a pagar de M (mesma
 * definição da Home), para passado e futuro. Antes o committed era
 * "faturas por ciclo + fixas", que não conversava com a Home nem
 * incluía débitos de conta. `actual` (meses passados) é o mesmo total
 * realizado — planejado e realizado agora falam a mesma língua.
 * expectedRevenue é a receita registrada do mês (0 sem registro, sem
 * jitter inventado); startsNegative = committed > expectedRevenue.
 */
export function projectionFor(
  ds: FinanceDataset,
  fromMonth: MonthKey,
  months: number,
): ProjectionMonth[] {
  const count = Math.max(1, Math.min(120, months));
  const past = Math.min(PROJECTION_PAST_MONTHS, count - 1);
  const out: ProjectionMonth[] = [];
  for (let i = -past; i < count - past; i++) {
    const m = addMonths(fromMonth, i);
    const committed = dueTotals(ds, m).totalToPay;
    const expectedRevenue = revenueForMonth(ds, m);
    out.push({
      month: m,
      label: monthLabel(m, true),
      committed,
      actual: i < 0 ? committed : null,
      expectedRevenue,
      projectedBalance: round2(expectedRevenue - committed),
      startsNegative: committed > expectedRevenue,
    });
  }
  return out;
}

export function checklistFor(
  ds: FinanceDataset,
  month: MonthKey,
  currentMonth: MonthKey,
): ClosingChecklistItem[] {
  const fixed = ds.fixedBills.filter((b) => b.isFixed);
  const paidCount = fixed.filter((b) => ds.paidFixedIds.includes(b.id)).length;
  const revenue = revenueForMonth(ds, month);
  const activePluggy = ds.pluggyItems.filter((p) => p.status === 'ACTIVE');
  const isPast = month < currentMonth;

  const invoices: ClosingChecklistItem =
    ds.cards.length === 0
      ? { id: 'faturas', label: 'Faturas dos cartões conferidas', status: 'done', detail: 'nenhum cartão conectado' }
      : isPast
        ? {
            id: 'faturas',
            label: 'Faturas dos cartões conferidas',
            status: 'done',
            detail: `${ds.cards.length} ${ds.cards.length === 1 ? 'fatura' : 'faturas'} · mês encerrado`,
          }
        : {
            id: 'faturas',
            label: 'Faturas dos cartões conferidas',
            status: 'pending',
            detail: `${ds.cards.length} ${ds.cards.length === 1 ? 'fatura vence' : 'faturas vencem'} no mês`,
          };

  const bills: ClosingChecklistItem =
    fixed.length === 0
      ? { id: 'fixas', label: 'Contas fixas pagas', status: 'done', detail: 'nenhuma conta fixa no mês' }
      : paidCount === fixed.length
        ? { id: 'fixas', label: 'Contas fixas pagas', status: 'done', detail: `${paidCount} de ${fixed.length}` }
        : paidCount > 0
          ? { id: 'fixas', label: 'Contas fixas pagas', status: 'partial', detail: `${paidCount} de ${fixed.length}` }
          : { id: 'fixas', label: 'Contas fixas pagas', status: 'pending', detail: `0 de ${fixed.length}` };

  const income: ClosingChecklistItem =
    revenue > 0
      ? { id: 'receita', label: 'Receita do mês confirmada', status: 'done', detail: formatBRL(revenue) }
      : { id: 'receita', label: 'Receita do mês confirmada', status: 'pending', detail: 'nenhuma receita registrada' };

  const pluggy: ClosingChecklistItem =
    activePluggy.length > 0
      ? {
          id: 'pluggy',
          label: 'Conta conectada via Open Finance',
          status: 'done',
          detail:
            activePluggy.length === 1 && activePluggy[0].connectorName
              ? activePluggy[0].connectorName
              : `${activePluggy.length} ${activePluggy.length === 1 ? 'conexão ativa' : 'conexões ativas'}`,
        }
      : { id: 'pluggy', label: 'Conta conectada via Open Finance', status: 'pending', detail: 'nenhuma conexão ativa' };

  return [invoices, bills, income, pluggy];
}

// ── Saldo de conta manual e custo recorrente do cartão ──────────────────

/**
 * Saldo atual da conta manual: saldo inicial + créditos até hoje −
 * débitos com vencimento até hoje. Débito agendado (dia fixo no mês
 * seguinte) ainda não derruba o saldo atual — derruba o Saldo previsto
 * via Total a pagar do mês do vencimento.
 */
export function manualAccountBalance(
  account: AccountSummary,
  transactions: Transaction[],
  todayISO: string,
): number {
  const decorated = decorateAccount(account);
  const byName = new Map([[decorated.name, decorated]]);
  let balance = decorated.initialBalance ?? decorated.balance;
  for (const tx of transactions) {
    if (tx.cardId || tx.accountLabel !== decorated.name) continue;
    if (tx.type === 'CREDIT') {
      if (tx.date.slice(0, 10) <= todayISO) balance += tx.amount;
    } else {
      const due = accountDebitDueDate(tx, byName);
      if (due && due <= todayISO) balance -= tx.amount;
    }
  }
  return round2(balance);
}

/** Contas para exibição: manual com saldo derivado, conectada como está. */
export function accountsForDisplay(
  ds: FinanceDataset,
  todayISO: string,
): AccountSummary[] {
  return ds.accounts.map((a) => {
    const decorated = decorateAccount(a);
    if (!decorated.manual) return decorated;
    return { ...decorated, balance: manualAccountBalance(a, ds.transactions, todayISO) };
  });
}

/** Cartões com custo recorrente derivado dos lançamentos do mês corrente. */
export function cardsWithRecurringCost(
  ds: FinanceDataset,
  currentMonth: MonthKey,
): Card[] {
  const recByCard = new Map<string, number>();
  for (const tx of ds.transactions) {
    if (
      tx.type === 'DEBIT' &&
      tx.isRecurring &&
      tx.cardId &&
      tx.date.startsWith(currentMonth)
    ) {
      recByCard.set(tx.cardId, round2((recByCard.get(tx.cardId) ?? 0) + tx.amount));
    }
  }
  const connectedIds = new Set(
    ds.accounts.filter((a) => a.pluggyId).map((a) => a.pluggyId as string),
  );
  return ds.cards.map((c) => ({
    ...c,
    recurringCost: recByCard.get(c.id) ?? 0,
    // Conectado = existe conta da conexão com o mesmo id (o sync grava
    // o cartão com id = pluggyId da conta de cartão).
    connected: c.connected ?? connectedIds.has(c.id),
  }));
}

/** Descrições distintas recentes (autocomplete do Adicionar), com teto. */
export function descriptionHints(
  transactions: Transaction[],
  limit = 50,
): DescriptionHint[] {
  const seen = new Set<string>();
  const out: DescriptionHint[] = [];
  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  for (const tx of sorted) {
    const key = normalizeDescription(tx.description);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      description: tx.description,
      // Só categoria padrão vira sugestão; pendente não sugere nada.
      category: canonicalCategory(tx.category) ?? '',
      channel: tx.channel,
      cardId: tx.cardId,
      accountLabel: tx.accountLabel,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export function todayISODate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
