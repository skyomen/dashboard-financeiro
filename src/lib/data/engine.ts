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
 *
 * DEFINIÇÃO ÚNICA (§8.9, modelo fechado do Meykson): ele recebe perto
 * do dia 05 e paga o consumo do mês anterior. O mês M é o mês de
 * CONSUMO; o cartão dele fecha dia 03 e vence dia 10, então o que
 * consome a partir do fechamento de dezembro entra na fatura que
 * vence em janeiro. Todas as telas derivam da mesma definição:
 *
 *   Total despesas(M) = faturas que VENCEM em M+1 (o ciclo consumido
 *                       em M, pago no vencimento do mês seguinte)
 *                     + contas fixas fora do cartão do mês M
 *                     + débitos de conta/manuais/órfãos LANÇADOS em M
 *
 * Janela exata por cartão: a fatura que vence em M+1, ou seja o ciclo
 * (closeDay+1 do mês anterior ao fechamento) até o closeDay do mês de
 * fechamento — para fecha 03/vence 10, despesas de dezembro = ciclo
 * 04/dez–03/jan, vencido 10/jan. Cartões com fechamentos diferentes:
 * cada um contribui a sua fatura que vence em M+1 (ex.: fecha 28/
 * vence 05 → ciclo 29/nov–28/dez vencido 05/jan também é despesa de
 * dezembro). Compra NO dia do fechamento (03/dez) entra na fatura que
 * fecha nesse dia (vence 10/dez, despesa de novembro): é a regra que
 * os dados do banco indicam — o fechamento é o último dia do ciclo
 * que fecha (billClosingDate/billForecast da conexão), e o ciclo novo
 * começa no dia seguinte. Parcela de cartão entra no ciclo da fatura
 * (transação ou definição, sem dobrar); fixa fora de cartão entra no
 * mês M; fixa no cartão não soma de novo (já está na fatura quando
 * cobrada). Débito "Pagamento de fatura" na conta NÃO soma: a fatura
 * já contou pelo ciclo (critério em isInvoicePaymentDebit).
 *
 * Categorias/"Gasto do mês" da Home, histórico e Análise usam
 * exatamente esse total (até o momento). O `committed` da projeção
 * (Fluxo de Caixa e "Comprometido 6 meses" de Parcelas) é a base de
 * COMPROMISSO: o mesmo total + parcelas do ciclo ainda a lançar —
 * rotulada assim nas telas. Nenhum número dobra e nenhum some: cada
 * compra cai em exatamente um ciclo e cada ciclo em exatamente um
 * mês de despesas.
 *
 * §8.11 (decisão do Meykson, substitui a base do §8.10): o hero é o
 * ciclo DO PERÍODO, ATÉ O MOMENTO — lançados do ciclo − estornos do
 * ciclo (crédito abate, como no banco; "pagamento recebido" não,
 * quita o ciclo anterior), SEM as parcelas do ciclo ainda a lançar,
 * mais conta/manual e fixas do mês. Palavras dele: "quero o ciclo
 * do periodo ou seja até o momento, o ciclo completo não faz
 * sentido! os valores de parcelas, eu vejo em parcelas". A linha de
 * cartão da decomposição é exatamente a fatura atual até o momento
 * (ex.: R$ 4.899,66) e TODAS as movimentações do ciclo estão em
 * Movimentações somando esse valor. Parcelas a lançar/abertas são
 * compromisso futuro: aparecem só em Parcelas e nas projeções
 * (Fluxo de Caixa / Comprometido, committed = hero + parcelas a
 * lançar do ciclo), bases rotuladas como compromisso — nunca no
 * hero, nas categorias nem no Saldo previsto.
 *
 * §8.14 (dados reais dez/2026): (1) a fatura de um lançamento de
 * cartão conectado é o mês que o BANCO informou (billForecast) —
 * parcela datada 03/dez já era da fatura de janeiro (R$ 4.745,10) e
 * a janela por data errava na borda do fechamento; sem forecast
 * (manual) vale a janela por closeDay (invoiceMonthForTransaction).
 * (2) Não-despesa de conta (transferência para si mesmo, aplicação,
 * transferência interna; resgate no crédito) sai de total/
 * categorias/timeline/receita e fica listada como "não soma"
 * (critério conservador em categories.ts). (3) Fixa 'cartao' sem
 * cartão não conta em hero nem compromisso. Todas as páginas leem
 * estes totais do summary — nenhuma recalcula da lista crua.
 *
 * A timeline "Próximos vencimentos" mantém, por desenho, a base de
 * CAIXA (o que vence em M: fatura vencida em M = despesas de M−1 no
 * cartão) e é rotulada assim na Home/Análise para não parecer
 * divergência. Vencimento de débito fora do cartão nessa base:
 *   - conta manual com dia fixo (dueDay 1–31): esse dia no mês seguinte
 *     ao lançamento, com clamp no fim do mês;
 *   - conta manual "na hora", conta conectada e órfão legado (sem
 *     cartão nem conta): a própria data do lançamento — nunca um
 *     vencimento futuro inventado.
 * No Total despesas, porém, conta/manual conta no mês do LANÇAMENTO
 * (consumo), tenha ou não dia fixo de vencimento.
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
  dueMonthForInvoice,
  invoiceMonthDueIn,
  invoiceMonthForDate,
  invoiceMonthForTransaction,
  isoDate,
} from '@/lib/billing';
import { installmentInMonth } from '@/lib/db/repository';
import { cardLimitView } from '@/lib/card-limits';
import type { RecurrenceRule, TxFlag } from '@/lib/db/repository';
import { normalizeDescription } from '@/lib/data/recurrence';
import {
  canonicalCategory,
  isCardPaymentCredit,
  isInvoicePaymentDebit,
  isNonExpenseAccountDebit,
  isNonRevenueAccountCredit,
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
  { name: 'Estornos', color: '#34d399' },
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
  pluggyItems: {
    status: string;
    connectorName?: string;
    /** Id da conexão e última sincronização (§8.15: auto-sync ao abrir). */
    itemId?: string;
    lastSyncAt?: string;
  }[];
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

/**
 * Pagamento de fatura na conta conectada: só é excluído dos totais
 * quando existe cartão no app (a fatura já conta pelo ciclo). Sem
 * cartão, é despesa de verdade e conta normalmente.
 */
export function isCountedInvoicePayment(ds: FinanceDataset, tx: Transaction): boolean {
  return (
    ds.cards.length > 0 &&
    isInvoicePaymentDebit(
      tx,
      ds.cards.flatMap((c) => [c.name, c.bankName ?? '']),
    )
  );
}

/** Débitos de conta/órfãos vencendo no mês, com a data de vencimento.
 * Pagamento de fatura fica fora: a fatura já é evento próprio na
 * timeline (somar os dois dobraria o vencimento). */
export function accountDebitsDueIn(
  ds: FinanceDataset,
  month: MonthKey,
): { tx: Transaction; dueDate: string }[] {
  const byName = accountsByName(ds);
  const out: { tx: Transaction; dueDate: string }[] = [];
  for (const tx of ds.transactions) {
    if (isCountedInvoicePayment(ds, tx)) continue;
    // Não-despesa (§8.14) não é vencimento: dinheiro que mudou de lugar.
    if (isNonExpenseAccountDebit(tx)) continue;
    const dueDate = accountDebitDueDate(tx, byName);
    if (dueDate && dueDate.startsWith(month)) out.push({ tx, dueDate });
  }
  return out;
}

/**
 * Débitos de conta/manuais/órfãos LANÇADOS no mês (mês de consumo do
 * Total despesas), sem o pagamento de fatura. Conta manual com dia
 * fixo conta aqui no mês do lançamento; o vencimento dela continua
 * existindo na base de caixa da timeline (accountDebitsDueIn).
 */
export function accountDebitsLaunchedIn(ds: FinanceDataset, month: MonthKey): Transaction[] {
  return ds.transactions.filter(
    (tx) =>
      isAccountDebit(tx) &&
      tx.date.startsWith(month) &&
      !isCountedInvoicePayment(ds, tx) &&
      // Não-despesa (§8.14): transferência p/ si mesmo/aplicação fora
      // do total — continua listada em Movimentações como "não soma".
      !isNonExpenseAccountDebit(tx),
  );
}

// ── Fixas/recorrentes com prazo e exclusão com escopo (§8.13) ───────────

/**
 * Ocorrência mensal de uma fixa/recorrente no mês de CONSUMO M (o mês
 * em que ela entra no Total despesas — no cartão, o ciclo cuja fatura
 * vence em M+1). A recorrência tem início (startMonth; legado sem
 * início vale desde sempre), prazo final opcional (endMonth, inclusive;
 * sem prazo repete até cancelar) e meses excluídos um a um
 * (skippedMonths). Fora dessa janela a ocorrência simplesmente não
 * existe naquele mês — passado consolidado nunca é reescrito por um
 * cancelamento "deste mês em diante".
 */
export function fixedBillActiveInMonth(bill: FixedBill, month: MonthKey): boolean {
  if (bill.startMonth && month < bill.startMonth) return false;
  if (bill.endMonth && month > bill.endMonth) return false;
  if (bill.skippedMonths?.includes(month)) return false;
  return true;
}

export function billsActiveInMonth(bills: FixedBill[], month: MonthKey): FixedBill[] {
  return bills.filter((b) => fixedBillActiveInMonth(b, month));
}

/** Valida início/prazo de uma fixa/recorrente (mensagem amigável). */
export function validateFixedBillWindow(
  startMonth: MonthKey | undefined,
  endMonth: MonthKey | null | undefined,
): void {
  const valid = (m: unknown): m is MonthKey =>
    typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  if (startMonth !== undefined && !valid(startMonth)) {
    throw new Error('O mês de início precisa ser um mês válido.');
  }
  if (endMonth !== undefined && endMonth !== null && !valid(endMonth)) {
    throw new Error('O último mês precisa ser um mês válido, ou deixe sem prazo.');
  }
  if (startMonth && endMonth && endMonth < startMonth) {
    throw new Error('O último mês não pode ser antes do mês de início.');
  }
}

export type FixedBillDeleteScope = 'month' | 'fromMonth';

/**
 * Exclusão com escopo a partir de um mês (ex.: Netflix cancelada):
 * - 'month': apaga só a ocorrência daquele mês (skippedMonths); os
 *   meses seguintes continuam.
 * - 'fromMonth': apaga daquele mês em diante (endMonth = mês anterior);
 *   meses passados já consolidados ficam intactos.
 * Devolve a conta atualizada, ou null quando não sobra ocorrência
 * nenhuma (excluir a partir do primeiro mês) — aí o registro some.
 */
export function applyFixedBillDeletion(
  bill: FixedBill,
  scope: FixedBillDeleteScope,
  month: MonthKey,
): FixedBill | null {
  if (scope === 'month') {
    if (bill.startMonth === month && bill.endMonth === month) return null;
    const skipped = [...new Set([...(bill.skippedMonths ?? []), month])].sort();
    return { ...bill, skippedMonths: skipped };
  }
  const newEnd = addMonths(month, -1);
  if (bill.startMonth && newEnd < bill.startMonth) return null;
  return {
    ...bill,
    endMonth: newEnd,
    skippedMonths: (bill.skippedMonths ?? []).filter((m) => m < month),
  };
}

/**
 * Data em que a cobrança da ocorrência do mês de consumo M cai.
 * Fora do cartão: dia `day` do próprio mês (clamp). No cartão: o dia
 * `day` do mês-calendário cuja cobrança cai no ciclo de M — ex.:
 * fecha 03/vence 10, Netflix dia 02: a ocorrência de dezembro cobra
 * 02/jan (ciclo 04/dez–03/jan); dia 15 cobra 15/dez. Cada mês de
 * consumo tem exatamente uma data de cobrança (bijeção mês-calendário
 * ↔ mês de consumo, como nas parcelas).
 */
export function fixedChargeDate(bill: FixedBill, card: Card | undefined, month: MonthKey): string {
  const dateIn = (calMonth: MonthKey) => {
    const { year, monthIndex0 } = parseMonthKey(calMonth);
    const day = clampDay(bill.day, year, monthIndex0);
    return `${calMonth}-${String(day).padStart(2, '0')}`;
  };
  if (!card || bill.paymentMethod !== 'cartao') return dateIn(month);
  for (const calMonth of [addMonths(month, -1), month, addMonths(month, 1)]) {
    const date = dateIn(calMonth);
    const expenseMonth = addMonths(
      dueMonthForInvoice(card, invoiceMonthForDate(card, date)),
      -1,
    );
    if (expenseMonth === month) return date;
  }
  return dateIn(month);
}

/** O lançamento é a cobrança desta conta? Nome equivalente (um contendo
 * o outro, como nas parcelas) e valor próximo (preço de assinatura
 * muda um pouco; compra diferente do mesmo estabelecimento, não). */
function isFixedBillTx(bill: FixedBill, tx: Transaction): boolean {
  if (tx.type !== 'DEBIT') return false;
  if (!installmentNamesMatch(bill.name, tx.description)) return false;
  const tolerance = Math.max(2, bill.amount * 0.25);
  return Math.abs(tx.amount - bill.amount) <= tolerance;
}

export interface FixedOccurrence {
  bill: FixedBill;
  /** Data da cobrança da ocorrência (no cartão, dentro do ciclo de M). */
  chargeDate: string;
  /** Lançamento real que já cobrou esta ocorrência, quando existe. */
  postedTxId?: string;
  /** Quanto entra no Total despesas até o momento por esta ocorrência:
   * fixa fora do cartão ainda sem lançamento (o lançamento, quando
   * existe, já conta como débito de conta — somar os dois dobraria).
   * No cartão o hero é a fatura lançada: ocorrência sem lançamento
   * não inventa valor no hero. */
  heroAmount: number;
  /** Quanto é compromisso futuro (projeção/Comprometido): ocorrência
   * ainda sem lançamento no cartão (fixa ou recorrente) ou recorrente
   * fora do cartão. Já lançada = 0 (já está na fatura/débito). */
  toPostAmount: number;
  /** Quanto esta ocorrência entra no cálculo DO CICLO (§8.15, Saldo
   * previsto = saldo + receita prevista − faturas do ciclo − fixas/
   * recorrentes do ciclo): no cartão já lançada já está na fatura
   * (0 aqui, sem dobrar); no cartão ainda sem lançamento, o valor
   * da ocorrência; fora do cartão, o valor lançado (ou o cadastrado
   * sem lançamento) — movimentação de conta fora do ciclo não entra
   * no Saldo previsto, então a fixa dela conta por aqui, uma vez. */
  cycleAmount: number;
}

/**
 * Ocorrências ativas do mês M com o destino de cada valor — fonte
 * única para Home, categorias, timeline, projeção e fatura do cartão.
 * Sem dupla contagem: cobrança já lançada conta uma vez só, onde ela
 * realmente caiu (fatura do ciclo ou débito de conta do mês).
 */
export function fixedOccurrencesForMonth(
  ds: FinanceDataset,
  month: MonthKey,
): FixedOccurrence[] {
  const usedTxIds = new Set<string>();
  const accountDebits = accountDebitsLaunchedIn(ds, month);
  const out: FixedOccurrence[] = [];
  for (const bill of ds.fixedBills) {
    if (!fixedBillActiveInMonth(bill, month)) continue;
    const card =
      bill.paymentMethod === 'cartao'
        ? ds.cards.find((c) => c.id === bill.cardId)
        : undefined;
    let posted: Transaction | undefined;
    if (bill.paymentMethod === 'cartao' && card) {
      const invoiceMonth = invoiceMonthDueIn(card, addMonths(month, 1));
      posted = ds.transactions.find(
        (tx) =>
          tx.cardId === card.id &&
          // Cobrança lançada pertence à fatura do forecast (§8.14).
          invoiceMonthForTransaction(card, tx) === invoiceMonth &&
          !usedTxIds.has(tx.id) &&
          isFixedBillTx(bill, tx),
      );
    } else if (bill.paymentMethod !== 'cartao') {
      posted = accountDebits.find(
        (tx) => !usedTxIds.has(tx.id) && isFixedBillTx(bill, tx),
      );
    }
    if (posted) usedTxIds.add(posted.id);
    const heroAmount =
      bill.paymentMethod !== 'cartao' && bill.isFixed && !posted ? bill.amount : 0;
    // Fixa 'cartao' SEM cartão (§8.14): registro inválido (ex.:
    // sugestão aceita sem cardId) não infla hero nem compromisso —
    // sem fatura onde cair, não há compromisso provado. Ele confere/
    // corrige o cadastro; o motor só não conta.
    const cardlessCardBill = bill.paymentMethod === 'cartao' && !card;
    const toPostAmount =
      posted || cardlessCardBill
        ? 0
        : bill.paymentMethod === 'cartao' || !bill.isFixed
          ? bill.amount
          : 0;
    const cycleAmount = cardlessCardBill
      ? 0
      : bill.paymentMethod === 'cartao'
        ? posted
          ? 0
          : bill.amount
        : posted
          ? posted.amount
          : bill.amount;
    out.push({
      bill,
      chargeDate: fixedChargeDate(bill, card, month),
      postedTxId: posted?.id,
      heroAmount: round2(heroAmount),
      toPostAmount: round2(toPostAmount),
      cycleAmount: round2(cycleAmount),
    });
  }
  return out;
}

// ── Faturas e parcelas ──────────────────────────────────────────────────

export interface InvoiceDetail {
  card: Card;
  /** Fatura até o momento: lançado do ciclo − estornos (§8.11).
   * É o valor da Home/Movimentações — igual ao banco. */
  postedTotal: number;
  /** Compromisso completo conhecido: postedTotal + parcelas do
   * ciclo ainda a lançar. Base da timeline de vencimentos, da
   * projeção/Comprometido e do fallback de limite — nunca do hero. */
  invoiceTotal: number;
  txTotal: number;
  /** Créditos do ciclo que ABATEM a fatura (estorno/reembolso/cashback),
   * como no banco. O crédito "pagamento recebido" fica fora: quita o
   * ciclo anterior, já contado no mês dele (§8.10). */
  creditsTotal: number;
  /** Parcelas da definição que NÃO têm transação correspondente no ciclo
   * (quando a transação da parcela já está no ciclo, ela já conta no
   * txTotal — somar a definição também contaria duas vezes; o sync da
   * Pluggy cria a definição a partir da própria transação). */
  instTotal: number;
  /** Fixas/recorrentes deste cartão cuja ocorrência do mês de consumo
   * desta fatura ainda não foi lançada no ciclo (§8.13): compromisso
   * futuro, entra no invoiceTotal e na projeção — nunca no hero.
   * Cobrança já lançada está no txTotal e não soma de novo. */
  fixedToPostTotal: number;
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

/** Descrição normalizada sem a palavra "parcela" (o banco ora inclui
 * "Parcela 3/10", ora não — os dígitos já saem na normalização). */
function installmentNameKey(name: string): string {
  return normalizeDescription(name)
    .replace(/\bparcela\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nomes de parcelamento equivalentes: iguais ou um contendo o outro
 * ("amazon" × "amazon marketplace"), com mínimo de 4 caracteres para
 * não casar genérico curto. */
function installmentNamesMatch(a: string, b: string): boolean {
  const ka = installmentNameKey(a);
  const kb = installmentNameKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return short.length >= 4 && long.includes(short);
}

/** A transação é a parcela desta definição? (mesmo cartão, descrição
 * equivalente e mesmo total de parcelas, quando informado). Sem a
 * equivalência por contenção (§8.10), "Amazon" lançado + definição
 * "Amazon Parcela" dobravam a parcela no ciclo. */
function isInstallmentTxOf(tx: Transaction, def: InstallmentDef): boolean {
  if (tx.cardId !== def.cardId || tx.type !== 'DEBIT') return false;
  if (tx.paymentType !== 'INSTALLMENT' && !tx.totalInstallments) return false;
  if (tx.totalInstallments && tx.totalInstallments !== def.total) return false;
  return installmentNamesMatch(tx.description, def.name);
}

/** Créditos do cartão no ciclo que abatem a fatura (estorno etc.),
 * sem o "pagamento recebido" do ciclo anterior. */
export function cardCreditsInCycle(
  ds: FinanceDataset,
  card: Card,
  invoiceMonth: MonthKey,
): Transaction[] {
  return ds.transactions.filter(
    (tx) =>
      tx.cardId === card.id &&
      tx.type === 'CREDIT' &&
      invoiceMonthForTransaction(card, tx) === invoiceMonth &&
      !isCardPaymentCredit(tx),
  );
}

/** Fatura do ciclo que fecha no mês: postedTotal = lançado − estornos
 * (até o momento, §8.11); invoiceTotal soma também as parcelas do
 * ciclo sem transação correspondente (compromisso completo). */
export function invoiceDetail(
  ds: FinanceDataset,
  card: Card,
  invoiceMonth: MonthKey,
): InvoiceDetail {
  const { start, end } = cycleRange(card, invoiceMonth);
  // Seleção pela fatura do lançamento (§8.14): forecast do banco
  // quando presente, janela por closeDay sem ele. cycleStart/End
  // exibidos seguem a janela teórica do ciclo.
  const cycleTxs = ds.transactions.filter(
    (tx) =>
      tx.cardId === card.id &&
      tx.type === 'DEBIT' &&
      invoiceMonthForTransaction(card, tx) === invoiceMonth,
  );
  const txTotal = round2(cycleTxs.reduce((a, tx) => a + tx.amount, 0));
  const creditsTotal = round2(
    cardCreditsInCycle(ds, card, invoiceMonth).reduce((a, tx) => a + tx.amount, 0),
  );
  let instTotal = 0;
  const countedDefs: InstallmentDef[] = [];
  for (const def of ds.installmentDefs) {
    if (def.cardId !== card.id) continue;
    const amount = installmentAmountInInvoice(card, def, invoiceMonth);
    if (amount <= 0) continue;
    // Parcela já lançada como transação neste ciclo: já está no txTotal.
    if (cycleTxs.some((tx) => isInstallmentTxOf(tx, def))) continue;
    // Parcela datada neste ciclo teórico mas já lançada na fatura do
    // forecast (§8.14, ex.: 03/dez na fatura de janeiro): já conta lá
    // como posted — projetar aqui também dobraria o compromisso.
    if (
      ds.transactions.some(
        (tx) =>
          isInstallmentTxOf(tx, def) &&
          invoiceMonthForDate(card, tx.date) === invoiceMonth &&
          invoiceMonthForTransaction(card, tx) !== invoiceMonth,
      )
    ) {
      continue;
    }
    // Definição duplicada do mesmo parcelamento (a descrição mudou
    // entre syncs e nasceu uma segunda definição; a antiga nunca é
    // apagada): mesmo total/valor/início/dia e nome equivalente —
    // projeta uma vez só (§8.10).
    if (
      countedDefs.some(
        (other) =>
          other.total === def.total &&
          other.monthlyAmount === def.monthlyAmount &&
          other.startMonth === def.startMonth &&
          other.chargeDay === def.chargeDay &&
          installmentNamesMatch(other.name, def.name),
      )
    ) {
      continue;
    }
    countedDefs.push(def);
    instTotal += amount;
  }
  const due = dueDateForInvoice(card, invoiceMonth);
  const dueMonth = isoDate(due).slice(0, 7);
  // Mês de consumo desta fatura = mês anterior ao vencimento (§8.9):
  // é nele que a ocorrência da fixa/recorrente do cartão vive.
  const fixedToPostTotal = round2(
    fixedOccurrencesForMonth(ds, addMonths(dueMonth, -1))
      .filter((o) => o.bill.paymentMethod === 'cartao' && o.bill.cardId === card.id)
      .reduce((a, o) => a + o.toPostAmount, 0),
  );
  return {
    card,
    postedTotal: round2(txTotal - creditsTotal),
    invoiceTotal: round2(txTotal - creditsTotal + instTotal + fixedToPostTotal),
    txTotal,
    creditsTotal,
    instTotal: round2(instTotal),
    fixedToPostTotal,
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

/** Tudo que vence no mês (base de CAIXA da timeline): faturas vencendo
 * em M + fixas fora do cartão + débitos de conta/órfãos vencendo em M.
 * Não é mais o número da Home (§8.9): o hero é o Total despesas do mês
 * de consumo (expenseTotals). A fatura que vence em M é o consumo de
 * M−1 no cartão. */
export function dueTotals(ds: FinanceDataset, month: MonthKey): DueTotals {
  const invoicesDue = ds.cards.map((card) =>
    invoiceDetail(ds, card, invoiceMonthDueIn(card, month)),
  );
  const totalCardsDue = round2(invoicesDue.reduce((a, i) => a + i.invoiceTotal, 0));
  // Ocorrências ativas do mês (§8.13): fixa fora do cartão ainda sem
  // lançamento; a já lançada aparece como débito de conta, sem dobrar.
  const fixed = fixedOccurrencesForMonth(ds, month)
    .filter((o) => o.heroAmount > 0)
    .map((o) => o.bill);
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

export interface ExpenseTotals {
  /** Faturas que vencem em M+1 (ciclo consumido em M), uma por cartão. */
  invoices: InvoiceDetail[];
  /** Soma das faturas ATÉ O MOMENTO (lançado − estornos, §8.11). */
  totalCards: number;
  /** Parcelas do ciclo ainda a lançar — FORA do hero; compromisso
   * futuro visível em Parcelas e na projeção/Comprometido. */
  installmentsToPostTotal: number;
  /** Fixas/recorrentes do mês ainda sem lançamento (cartão segue o
   * ciclo; recorrente fora do cartão pelo mês) — FORA do hero,
   * compromisso futuro na projeção/Comprometido (§8.13). */
  fixedToPostTotal: number;
  /** Base de compromisso: totalExpenses + parcelas a lançar +
   * fixas/recorrentes a lançar. É o committed da projeção. */
  committedTotal: number;
  /** Fixas fora do cartão do mês (as pagas no cartão já estão na fatura). */
  fixed: FixedBill[];
  totalFixed: number;
  /** Débitos de conta/manuais/órfãos lançados em M, sem pagamento de fatura. */
  accountDebits: Transaction[];
  totalAccount: number;
  /** Total despesas do mês de consumo — o 1º valor do carrossel. */
  totalExpenses: number;
}

/**
 * Total despesas do mês de consumo M (§8.9 + §8.11, definição única):
 * faturas que vencem em M+1 ATÉ O MOMENTO (lançado − estornos, sem
 * parcelas a lançar) + fixas fora do cartão + débitos de
 * conta/manuais lançados em M. É o hero da Home, a base das
 * categorias, do histórico e do Saldo previsto. A base de
 * compromisso (committedTotal) soma as parcelas a lançar e alimenta
 * só a projeção/Comprometido. Ver a janela no topo do arquivo.
 */
export function expenseTotals(ds: FinanceDataset, month: MonthKey): ExpenseTotals {
  const dueMonth = addMonths(month, 1);
  const invoices = ds.cards.map((card) =>
    invoiceDetail(ds, card, invoiceMonthDueIn(card, dueMonth)),
  );
  const totalCards = round2(invoices.reduce((a, i) => a + i.postedTotal, 0));
  const installmentsToPostTotal = round2(invoices.reduce((a, i) => a + i.instTotal, 0));
  // Ocorrências do mês (§8.13): prazo/início/exceções valem em qualquer
  // mês navegável; cobrança já lançada não soma de novo em lugar nenhum.
  const occurrences = fixedOccurrencesForMonth(ds, month);
  const fixed = occurrences.filter((o) => o.heroAmount > 0).map((o) => o.bill);
  const totalFixed = round2(occurrences.reduce((a, o) => a + o.heroAmount, 0));
  const fixedToPostTotal = round2(occurrences.reduce((a, o) => a + o.toPostAmount, 0));
  const accountDebits = accountDebitsLaunchedIn(ds, month);
  const totalAccount = round2(accountDebits.reduce((a, tx) => a + tx.amount, 0));
  const totalExpenses = round2(totalCards + totalFixed + totalAccount);
  return {
    invoices,
    totalCards,
    installmentsToPostTotal,
    fixedToPostTotal,
    committedTotal: round2(totalExpenses + installmentsToPostTotal + fixedToPostTotal),
    fixed,
    totalFixed,
    accountDebits,
    totalAccount,
    totalExpenses,
  };
}

export interface ExpenseCycleWindow {
  cardId: string;
  cardName: string;
  cycleStart: string;
  cycleEnd: string;
  dueDate: string;
}

/** Janela do ciclo de cada cartão dentro do Total despesas de M
 * (a fatura que vence em M+1) — para o rótulo discreto em
 * Movimentações ("ciclo 04/dez–03/jan"). */
export function expenseCycleWindows(ds: FinanceDataset, month: MonthKey): ExpenseCycleWindow[] {
  return expenseTotals(ds, month).invoices.map((inv) => ({
    cardId: inv.card.id,
    cardName: inv.card.name,
    cycleStart: inv.cycleStart,
    cycleEnd: inv.cycleEnd,
    dueDate: inv.dueDate,
  }));
}

/**
 * Lançamentos do mês de consumo M para Movimentações (§8.9 tarefa 4
 * + §8.11), MESMA janela do Total despesas — fonte única:
 * - lançamento de CARTÃO, débito ou crédito: só o do ciclo da
 *   fatura que vence em M+1 (compra/estorno 02/dez fora de dezembro;
 *   04/dez, 02/jan e estorno 02/jan dentro, no cartão fecha 03/
 *   vence 10). Antes o estorno seguia o mês do lançamento: estorno
 *   de 01–03/jan sumia da lista de dezembro e o de 02/dez sobrava
 *   nela, e a lista não somava a fatura (§8.11);
 * - receita e lançamento de conta/manual/órfão: mês do lançamento.
 * O débito "Pagamento de fatura" e o crédito "Pagamento recebido"
 * continuam LISTADOS (não somem da tela), mas fora dos totais — a
 * fatura já conta pelo ciclo / o pagamento quita o ciclo anterior.
 * Ordenação: data desc, como o restante do app.
 * Débitos de cartão listados − estornos listados = fatura atual até
 * o momento; + conta/manual listados + fixas = Total despesas de M,
 * centavo a centavo (parcelas a lançar fora, §8.11).
 */
export function transactionsForExpenseMonth(ds: FinanceDataset, month: MonthKey): Transaction[] {
  const cardsById = new Map(ds.cards.map((c) => [c.id, c]));
  return ds.transactions.filter((tx) => {
    if (tx.cardId) {
      const card = cardsById.get(tx.cardId);
      if (!card) return tx.date.startsWith(month);
      // Mesma seleção da fatura (§8.14): forecast do banco ou janela.
      return (
        invoiceMonthForTransaction(card, tx) ===
        invoiceMonthDueIn(card, addMonths(month, 1))
      );
    }
    return tx.date.startsWith(month);
  });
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
  let nonRevenueConnected = 0;
  for (const tx of ds.transactions) {
    if (tx.type !== 'CREDIT' || tx.cardId || !tx.date.startsWith(month)) continue;
    const account = tx.accountLabel ? byName.get(tx.accountLabel) : undefined;
    const manualOrOrphan = !tx.accountLabel || account?.manual;
    if (isNonRevenueAccountCredit(tx)) {
      // Resgate/transferência dele mesmo (§8.14) não é receita. Na
      // conta conectada ele já entrou no agregado bruto do sync
      // (revenues soma todo crédito de conta) — abate aqui, na fonte
      // única, sem depender de re-sync. Manual/órfão simplesmente
      // não entra no extra.
      if (!manualOrOrphan) nonRevenueConnected += tx.amount;
      continue;
    }
    if (manualOrOrphan) extra += tx.amount;
  }
  return round2(Math.max(0, (ds.revenues.get(month) ?? 0) - nonRevenueConnected) + extra);
}

/**
 * Receita prevista AINDA A RECEBER no mês (§8.9), só de dado real
 * cadastrado: crédito sem cartão marcado como fixo/recorrente
 * (flag em Movimentações). Sem cadastro, zero honesto — nunca estima
 * a partir da receita passada sem marcação.
 *
 * Por padrão de descrição (normalizada), como uma fixa de despesa:
 * - crédito fixo/recorrente lançado no mês com data futura: é o valor
 *   cadastrado a receber;
 * - já recebido no mês (data <= hoje): zero — já está no saldo atual,
 *   somar de novo dobraria no Saldo previsto;
 * - padrão cadastrado em mês anterior e ainda sem crédito neste mês:
 *   prevê o total do mês mais recente do padrão (fixa se repete);
 * - mês passado ou anterior ao primeiro cadastro: zero.
 */
export function expectedRevenueForMonth(
  ds: FinanceDataset,
  month: MonthKey,
  todayISO: string = todayISODate(),
): number {
  if (month < todayISO.slice(0, 7)) return 0;
  const patterns = new Map<string, Transaction[]>();
  for (const tx of ds.transactions) {
    if (tx.type !== 'CREDIT' || tx.cardId || !(tx.isFixed || tx.isRecurring)) continue;
    if (isNonRevenueAccountCredit(tx)) continue;
    const key = normalizeDescription(tx.description);
    if (!key) continue;
    const list = patterns.get(key) ?? [];
    list.push(tx);
    patterns.set(key, list);
  }
  let total = 0;
  for (const list of patterns.values()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    if (month < sorted[0].date.slice(0, 7)) continue;
    const inMonth = sorted.filter((tx) => tx.date.startsWith(month));
    if (inMonth.length > 0) {
      if (inMonth.some((tx) => tx.date.slice(0, 10) <= todayISO)) continue;
      total += inMonth.reduce((a, tx) => a + tx.amount, 0);
      continue;
    }
    const before = sorted.filter((tx) => tx.date.slice(0, 7) < month);
    if (before.length === 0) continue;
    const lastMonth = before[before.length - 1].date.slice(0, 7);
    total += before
      .filter((tx) => tx.date.startsWith(lastMonth))
      .reduce((a, tx) => a + tx.amount, 0);
  }
  return round2(total);
}

/**
 * Receita esperada TOTAL do mês para a projeção: o maior entre a
 * receita registrada do mês e o padrão fixo/recorrente do mês
 * (recebido + ainda a receber). Antes do salário cair, projeta o
 * padrão; depois que cai, vale o registrado — sem somar os dois.
 */
export function projectedRevenueForMonth(
  ds: FinanceDataset,
  month: MonthKey,
  todayISO: string = todayISODate(),
): number {
  const actual = revenueForMonth(ds, month);
  const flaggedInMonth = round2(
    ds.transactions
      .filter(
        (tx) =>
          tx.type === 'CREDIT' &&
          !tx.cardId &&
          (tx.isFixed || tx.isRecurring) &&
          !isNonRevenueAccountCredit(tx) &&
          tx.date.startsWith(month) &&
          tx.date.slice(0, 10) <= todayISO,
      )
      .reduce((a, tx) => a + tx.amount, 0),
  );
  const patternTotal = round2(flaggedInMonth + expectedRevenueForMonth(ds, month, todayISO));
  return Math.max(actual, patternTotal);
}

// ── Categorias e gasto do mês ───────────────────────────────────────────

export interface CategoryResult {
  categories: CategorySpend[];
  spendTotal: number;
  spendOneOff: number;
}

/**
 * Gasto por categoria do mês, na MESMA base do Total despesas
 * (§8.9 + §8.11, até o momento): débitos de cartão no ciclo da
 * fatura que vence em M+1 − estornos do ciclo + débitos de
 * conta/órfão lançados no mês (sem pagamento de fatura) + fixas fora
 * do cartão (agrupadas em "Contas fixas"). Parcelas a lançar fora
 * (compromisso futuro, Parcelas/projeção); parcela já lançada está
 * no débito do cartão, na categoria dela. Fixa paga no cartão não
 * entra de novo. Por construção,
 * spendTotal === expenseTotals(M).totalExpenses.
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
    // Mesmo ciclo do Total despesas: a fatura que vence em M+1.
    const invoiceMonth = invoiceMonthDueIn(card, addMonths(month, 1));
    const cycleTxs = ds.transactions.filter(
      (tx) =>
        tx.cardId === card.id &&
        tx.type === 'DEBIT' &&
        invoiceMonthForTransaction(card, tx) === invoiceMonth,
    );
    for (const tx of cycleTxs) add(tx.category, tx.amount, isOneOff(tx));
    // Estornos do ciclo abatendo, como na fatura até o momento
    // (§8.11). Parcelas a lançar fora desta base.
    for (const credit of cardCreditsInCycle(ds, card, invoiceMonth)) {
      const canon = canonicalCategory(credit.category);
      const bucket = canon && canon !== 'Receita' ? canon : 'Estornos';
      add(bucket, -credit.amount, isOneOff(credit));
    }
  }
  for (const tx of accountDebitsLaunchedIn(ds, month)) {
    add(tx.category, tx.amount, isOneOff(tx));
  }
  const fixedTotal = round2(
    fixedOccurrencesForMonth(ds, month).reduce((a, o) => a + o.heroAmount, 0),
  );
  if (fixedTotal > 0) add('Contas fixas', fixedTotal, false);

  const categories = [...byCat.entries()]
    // Bucket negativo (estorno maior que o gasto da categoria no
    // ciclo) continua visível: sem ele a soma das categorias não
    // fecharia com o Total despesas.
    .filter(([, v]) => v !== 0)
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
      expense: expenseTotals(ds, m).totalExpenses,
    });
  }
  return points;
}

export function summaryFor(
  ds: FinanceDataset,
  month: MonthKey,
  todayISO: string = todayISODate(),
): MonthSummary {
  const revenue = revenueForMonth(ds, month);
  const expectedRevenue = expectedRevenueForMonth(ds, month, todayISO);
  const cycleInvoices = ds.cards.map((card) => invoiceDetail(ds, card, month));
  const expenses = expenseTotals(ds, month);
  const due = dueTotals(ds, month);
  // Saldo do mês (receita registrada − despesas do mês de consumo).
  // O Saldo previsto do carrossel é outra conta, feita na Home:
  // saldo atual + receita prevista a receber − total despesas.
  const projectedBalance = round2(revenue - expenses.totalExpenses);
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
    totalCards: expenses.totalCards,
    totalFixed: expenses.totalFixed,
    totalAccount: expenses.totalAccount,
    totalExpenses: expenses.totalExpenses,
    // §8.15: hero = faturas do ciclo; total geral só secundário.
    heroTotal: expenses.totalCards,
    generalTotal: expenses.totalExpenses,
    cycleFixedTotal: round2(
      fixedOccurrencesForMonth(ds, month).reduce(
        (a, o) => a + o.cycleAmount,
        0,
      ),
    ),
    expenseBreakdown: {
      cards: expenses.invoices.map((inv) => ({
        cardId: inv.card.id,
        cardName: inv.card.name,
        cycleStart: inv.cycleStart,
        cycleEnd: inv.cycleEnd,
        dueDate: inv.dueDate,
        launchedTotal: inv.txTotal,
        creditsTotal: inv.creditsTotal,
        installmentsTotal: inv.instTotal,
        fixedToPostTotal: inv.fixedToPostTotal,
        // Fatura atual até o momento (§8.11): lançado − estornos.
        // installmentsTotal fica exposto só como compromisso futuro
        // (Parcelas/projeção) — fora deste total e do hero.
        total: inv.postedTotal,
      })),
      totalCards: expenses.totalCards,
      accountTotal: expenses.totalAccount,
      accountCount: expenses.accountDebits.length,
      fixedTotal: expenses.totalFixed,
      fixedCount: expenses.fixed.length,
      fixedToPostTotal: expenses.fixedToPostTotal,
      totalExpenses: expenses.totalExpenses,
    },
    // Alias de compatibilidade: mesmo valor do Total despesas (§8.9).
    totalToPay: expenses.totalExpenses,
    expectedRevenue,
    spendTotal,
    spendOneOff,
    projectedBalance,
    balancePct: revenue > 0 ? Math.round((projectedBalance / revenue) * 100) : 0,
    installmentsOpenTotal,
    installmentsMonthly,
    installmentsCount: installments.length,
    categories,
    expenseCycles: expenses.invoices.map((inv) => ({
      cardId: inv.card.id,
      cardName: inv.card.name,
      cycleStart: inv.cycleStart,
      cycleEnd: inv.cycleEnd,
      dueDate: inv.dueDate,
    })),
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
      // Fatura do ciclo de consumo do mês selecionado (§8.13) — a
      // mesma da Home/Movimentações, em qualquer mês navegável.
      const expenseInv = expenses.invoices.find((i) => i.card.id === inv.card.id);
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
        expensePostedTotal: expenseInv?.postedTotal ?? 0,
        expenseCycleStart: expenseInv?.cycleStart ?? inv.cycleStart,
        expenseCycleEnd: expenseInv?.cycleEnd ?? inv.cycleEnd,
        expenseDueDate: expenseInv?.dueDate ?? inv.dueDate,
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
 * Projeção: committed(M) é a base de COMPROMISSO do mês de consumo
 * (§8.11): Total despesas até o momento + parcelas do ciclo ainda a
 * lançar — o compromisso futuro inteiro, como o Fluxo de Caixa e o
 * Comprometido 6 meses precisam (rotulado assim nas telas; difere
 * do hero exatamente pelas parcelas a lançar).
 * `actual` (meses passados) é o Total despesas realizado (lançado).
 * expectedRevenue é a receita esperada total do mês (registrada ou
 * padrão fixo/recorrente cadastrado, o maior dos dois — nunca a soma;
 * 0 sem registro nem cadastro, sem jitter inventado);
 * startsNegative = committed > expectedRevenue.
 */
export function projectionFor(
  ds: FinanceDataset,
  fromMonth: MonthKey,
  months: number,
  todayISO: string = todayISODate(),
): ProjectionMonth[] {
  const count = Math.max(1, Math.min(120, months));
  const past = Math.min(PROJECTION_PAST_MONTHS, count - 1);
  const out: ProjectionMonth[] = [];
  for (let i = -past; i < count - past; i++) {
    const m = addMonths(fromMonth, i);
    const totals = expenseTotals(ds, m);
    const committed = totals.committedTotal;
    const expectedRevenue = projectedRevenueForMonth(ds, m, todayISO);
    out.push({
      month: m,
      label: monthLabel(m, true),
      committed,
      actual: i < 0 ? totals.totalExpenses : null,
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
  const fixed = billsActiveInMonth(ds.fixedBills, month).filter((b) => b.isFixed);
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
 * via Total despesas do mês do lançamento.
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
  const cardsById = new Map(ds.cards.map((c) => [c.id, c]));
  for (const tx of ds.transactions) {
    const card = tx.cardId ? cardsById.get(tx.cardId) : undefined;
    if (
      tx.type === 'DEBIT' &&
      tx.isRecurring &&
      card &&
      // Mesmo ciclo do mês corrente (§8.14), não o mês-calendário.
      invoiceMonthForTransaction(card, tx) ===
        invoiceMonthDueIn(card, addMonths(currentMonth, 1))
    ) {
      recByCard.set(card.id, round2((recByCard.get(card.id) ?? 0) + tx.amount));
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
