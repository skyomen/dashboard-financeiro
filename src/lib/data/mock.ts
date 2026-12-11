import { nonExpenseLabel } from '@/lib/categories';
import type { BootstrapData, CategorizeResult, FinanceProvider } from '@/lib/data/provider';
import type {
  AccountSummary,
  Card,
  CategoryGoal,
  ClosingChecklistItem,
  DashboardData,
  FixedBill,
  Installment,
  MonthKey,
  MonthSummary,
  PaymentMethod,
  PhysicalAsset,
  ProjectionMonth,
  RecurrenceSuggestion,
  Transaction,
  UserProfile,
} from '@/lib/types';
import { isManualTransactionId, PAYMENT_METHOD_LABELS } from '@/lib/types';
import { validateProfilePatch } from '@/lib/profile';
import { addMonths, currentMonthKey, monthSeed } from '@/lib/month';
import {
  accountsForDisplay,
  applyFixedBillDeletion,
  billsActiveInMonth,
  validateFixedBillWindow,
  CATEGORY_COLORS,
  decorateAccount,
  descriptionHints,
  encodeManualSubtype,
  installmentsForMonth,
  manualAccountBalance,
  mergeTransactions,
  parseManualSubtype,
  projectionFor,
  summaryFor,
  todayISODate,
  transactionsForExpenseMonth,
  type FinanceDataset,
  type ManualAccountKind,
} from '@/lib/data/engine';
import { getRepository } from '@/lib/db/memory';
import { installmentInMonth } from '@/lib/db/repository';
import { detectRecurrences, normalizeDescription } from '@/lib/data/recurrence';
import {
  canonicalCategory,
  isLearnableDescriptionKey,
  PENDING_CATEGORY,
  resolveCategory,
} from '@/lib/categories';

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
// do ciclo de cada cartão (motor em src/lib/data/engine.ts). Manter valores fixos
// escondia o ciclo real.
/** Dia do mês em que a receita é recebida (dia 5: paga os vencimentos do mês). */
export const INCOME_DAY = 5;
const BASE_REVENUE = 14000;

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Cores por categoria (mesma paleta do motor). */
export const CATEGORIES = CATEGORY_COLORS;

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
      // Fictícia do mock simula lançamento importado: não excluível.
      manual: false,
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
    manual: false,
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
  return billsActiveInMonth(await allBillsFor(month), month).filter((b) => b.isFixed);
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

  /** Dataset fictício no mesmo formato do provedor de banco: o motor
   * puro calcula os mesmos números em qualquer rota (rodada 3). */
  private async loadDataset(month: MonthKey, projectionMonths: number): Promise<FinanceDataset> {
    const repo = getRepository();
    const current = currentMonthKey();
    const fromMonth = addMonths(month, -8);
    const toMonth = addMonths(month, Math.max(1, Math.min(120, projectionMonths)));
    const txById = new Map<string, Transaction>();
    for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) {
      for (const tx of await this.getTransactions(m)) txById.set(tx.id, tx);
    }
    if (current < fromMonth || current > toMonth) {
      for (const tx of await this.getTransactions(current)) txById.set(tx.id, tx);
    }
    const revenues = new Map<MonthKey, number>();
    for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) revenues.set(m, revenueFor(m));
    const [cards, accountRows, fixedBills, paidFixedIds, pluggyItems, goals, assets, dismissed, confirmed] =
      await Promise.all([
        this.getCards(),
        repo.listAccounts(USER_ID),
        allBillsFor(month),
        repo.listPaidFixedBills(USER_ID, month),
        repo.listPluggyItems(USER_ID),
        repo.listCategoryGoals(USER_ID),
        repo.listPhysicalAssets(USER_ID),
        repo.listDismissedSuggestions(USER_ID),
        repo.listConfirmedSuggestions(USER_ID),
      ]);
    return {
      cards,
      accounts: accountRows.map((a) => ({
        id: a.id, name: a.name, type: a.type, subtype: a.subtype, balance: a.balance,
        currencyCode: a.currencyCode, itemId: a.itemId, pluggyId: a.pluggyId || undefined,
      })),
      transactions: [...txById.values()],
      installmentDefs: INSTALLMENT_DEFS,
      fixedBills,
      revenues,
      categoryColors: new Map(CATEGORY_COLORS.map((c) => [c.name, c.color])),
      pluggyItems: pluggyItems.map((i) => ({
        status: i.status,
        connectorName: i.connectorName,
        itemId: i.itemId,
        lastSyncAt: i.lastSyncAt?.toISOString(),
      })),
      paidFixedIds,
      goals: goals.map((g) => ({ id: g.id, category: g.category, targetAmount: g.targetAmount })),
      physicalAssets: assets.map((a) => ({
        id: a.id, name: a.name, type: a.type as PhysicalAsset['type'], value: a.value,
      })),
      // Mock não inventa posição: investimento do mock é conta, como antes.
      investmentPositions: [],
      dismissedSuggestions: dismissed,
      confirmedSuggestions: confirmed,
    };
  }

  private async dashboardFrom(
    ds: FinanceDataset,
    month: MonthKey,
    projectionMonths: number,
  ): Promise<DashboardData & { isEmpty: boolean }> {
    const summary = summaryFor(ds, month);
    return {
      summary,
      cards: ds.cards,
      installments: installmentsForMonth(ds, month),
      fixedBills: billsActiveInMonth(ds.fixedBills, month).filter((b) => b.isFixed),
      projection: projectionFor(ds, month, projectionMonths),
      checklist: await this.getClosingChecklist(month),
      isEmpty: false,
    };
  }

  async getBootstrap(month: MonthKey): Promise<BootstrapData> {
    const ds = await this.loadDataset(month, 66);
    const dashboard = await this.dashboardFrom(ds, month, 66);
    const transactions = transactionsForExpenseMonth(ds, month).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    const suggestions = (await this.getRecurrenceSuggestions(month)).filter(
      (sug) =>
        !ds.dismissedSuggestions.includes(sug.id) && !ds.confirmedSuggestions.includes(sug.id),
    );
    return {
      ...dashboard,
      month,
      transactions,
      suggestions,
      accounts: accountsForDisplay(ds, todayISODate()),
      physicalAssets: ds.physicalAssets,
      investmentPositions: ds.investmentPositions,
      pluggyCount: ds.pluggyItems.length,
      connections: ds.pluggyItems
        .filter((i) => i.itemId)
        .map((i) => ({
          itemId: i.itemId as string,
          status: i.status,
          lastSyncAt: i.lastSyncAt,
        })),
      bills: {
        fixed: billsActiveInMonth(ds.fixedBills, month).filter((b) => b.isFixed),
        recurringOnly: billsActiveInMonth(ds.fixedBills, month).filter(
          (b) => b.isRecurring && !b.isFixed,
        ),
      },
      goals: ds.goals,
      descriptionHints: descriptionHints(transactions, 50),
      pendingCategorization: ds.transactions.filter((t) => t.categoryPending && !nonExpenseLabel(t)).slice(0, 300),
      pendingCategorizationCount: ds.transactions.filter((t) => t.categoryPending && !nonExpenseLabel(t)).length,
    };
  }

  async getDashboard(
    month: MonthKey,
    projectionMonths: number,
  ): Promise<DashboardData & { isEmpty: boolean }> {
    const ds = await this.loadDataset(month, projectionMonths);
    return this.dashboardFrom(ds, month, projectionMonths);
  }

  /** Mesma validação de instrumento do provedor de banco. */
  private async validateInstrument(input: {
    cardId?: string;
    channel?: PaymentMethod;
    accountLabel?: string;
  }): Promise<{ cardId?: string; channel: PaymentMethod; accountLabel?: string }> {
    const [cards, accountRows] = await Promise.all([
      this.getCards(),
      getRepository().listAccounts(USER_ID),
    ]);
    const brlAccounts = accountRows.filter((a) => (a.currencyCode || 'BRL') === 'BRL');
    if (cards.length === 0 && brlAccounts.length === 0) {
      throw new Error('Cadastre um cartão ou uma conta antes de lançar uma movimentação.');
    }
    const wantsCard =
      input.channel === 'cartao' || (input.channel === undefined && Boolean(input.cardId));
    if (wantsCard) {
      if (!input.cardId) throw new Error('Escolha um cartão para este lançamento.');
      if (!cards.some((c) => c.id === input.cardId)) throw new Error('Cartão não encontrado.');
      return { cardId: input.cardId, channel: 'cartao', accountLabel: undefined };
    }
    const label = input.accountLabel?.trim();
    if (!label) throw new Error('Escolha um cartão ou uma conta para este lançamento.');
    const account = brlAccounts.find((a) => a.name === label);
    if (!account) throw new Error('Conta não encontrada. Escolha uma conta cadastrada.');
    const channel =
      input.channel && input.channel !== 'cartao'
        ? input.channel
        : parseManualSubtype(account.subtype)
          ? 'pix'
          : 'debito';
    return { cardId: undefined, channel, accountLabel: account.name };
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
    const all = billsActiveInMonth(await allBillsFor(month), month);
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
    startMonth?: MonthKey;
    endMonth?: MonthKey | null;
  }): Promise<FixedBill> {
    const name = input.name.trim();
    if (!name) throw new Error('Dê um nome para a conta (ex.: Aluguel).');
    const startMonth = input.startMonth ?? currentMonthKey();
    validateFixedBillWindow(startMonth, input.endMonth ?? null);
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
      startMonth,
      endMonth: input.endMonth ?? null,
      skippedMonths: [],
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
      startMonth: MonthKey;
      endMonth: MonthKey | null;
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
    validateFixedBillWindow(next.startMonth, next.endMonth ?? null);
    next.name = next.name.trim();
    next.amount = Math.round(next.amount * 100) / 100;
    if (next.paymentMethod !== 'cartao') next.cardId = undefined;
    await getRepository().upsertFixedBill(USER_ID, next);
    return next;
  }

  async deleteFixedBill(
    id: string,
    scope?: 'month' | 'fromMonth',
    month?: MonthKey,
  ): Promise<void> {
    const repo = getRepository();
    const current = (await allBillsFor(currentMonthKey())).find((b) => b.id === id);
    if (!current) throw new Error('Conta não encontrada.');
    if (scope) {
      // Exclusão com escopo (§8.13): vira override com prazo/exceção —
      // inclusive conta do modelo, sem apagar meses passados.
      const fromMonth = month ?? currentMonthKey();
      validateFixedBillWindow(fromMonth, null);
      const next = applyFixedBillDeletion(current, scope, fromMonth);
      if (!next) {
        if (FIXED_BILLS_DEF.some((d) => d.id === id)) {
          await repo.markFixedBillDeleted(USER_ID, id);
        } else {
          await repo.deleteFixedBill(USER_ID, id);
        }
      } else {
        await repo.upsertFixedBill(USER_ID, next);
      }
      return;
    }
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
      const resolved = resolveCategory({
        manualCategory: ov?.category,
        learnedCategory: rule?.category,
        bankCategory: tx.category,
      });
      out.push({
        ...base,
        isRecurring,
        isFixed,
        recurrenceSource,
        manual: isManualTransactionId(tx.id),
        category: resolved.category,
        categoryPending: resolved.pending,
        bankCategory:
          resolved.pending && tx.category !== PENDING_CATEGORY ? tx.category : undefined,
      });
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
        manual: isManualTransactionId(ov.id),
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
    let current = /^\d{4}-\d{2}$/.test(month ?? '')
      ? (await this.getTransactions(month)).find((t) => t.id === id)
      : undefined;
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
    if (patch.category !== undefined && !canonicalCategory(patch.category)) {
      throw new Error('Escolha uma das categorias padrão do Settle.');
    }
    if (patch.type !== undefined && patch.type !== 'DEBIT' && patch.type !== 'CREDIT') {
      throw new Error('O tipo precisa ser receita ou despesa.');
    }
    if (patch.channel !== undefined && !['cartao', 'pix', 'boleto', 'debito'].includes(patch.channel)) {
      throw new Error('A origem precisa ser cartão, Pix, boleto ou débito.');
    }
    const instrumentPatch =
      patch.channel !== undefined || patch.cardId !== undefined || patch.accountLabel !== undefined;
    const instrument = await this.validateInstrument(
      instrumentPatch
        ? { cardId: patch.cardId, channel: patch.channel, accountLabel: patch.accountLabel }
        : { cardId: current.cardId, channel: current.channel, accountLabel: current.accountLabel },
    );
    const updated: Transaction = {
      ...current,
      description: patch.description?.trim() ?? current.description,
      amount:
        patch.amount !== undefined ? Math.round(patch.amount * 100) / 100 : current.amount,
      date: patch.date ?? current.date,
      category: patch.category !== undefined ? (canonicalCategory(patch.category) as string) : current.category,
      ...instrument,
      type: patch.type ?? current.type,
      isRecurring: patch.isRecurring ?? current.isRecurring ?? false,
      isFixed: patch.isFixed ?? current.isFixed ?? false,
      recurrenceSource:
        patch.isRecurring !== undefined || patch.isFixed !== undefined
          ? 'manual'
          : current.recurrenceSource,
    };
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

  async categorizeTransaction(id: string, categoryInput: string): Promise<CategorizeResult> {
    const category = canonicalCategory(categoryInput);
    if (!category) throw new Error('Escolha uma das categorias padrão do Settle.');
    const repo = getRepository();
    // Procura nos últimos 12 meses + overrides (mock não tem tabela).
    let current: Transaction | undefined;
    const all: Transaction[] = [];
    for (let i = 11; i >= -1; i--) {
      const txs = await this.getTransactions(addMonths(currentMonthKey(), -i));
      all.push(...txs);
      current = current ?? txs.find((t) => t.id === id);
    }
    if (!current) {
      const ov = (await repo.listTxOverrides(USER_ID)).find((o) => o.id === id);
      if (!ov) throw new Error('Movimentação não encontrada.');
      current = ov;
    }
    const updated: Transaction = { ...current, category, categoryPending: false, bankCategory: undefined };
    await repo.saveTxOverride(USER_ID, updated);
    const key = normalizeDescription(current.description);
    const learned = isLearnableDescriptionKey(key);
    let appliedTo = 0;
    let remainingPending = 0;
    if (learned) {
      const prev = (await repo.listRecurrenceRules(USER_ID)).find((r) => r.descriptionKey === key);
      await repo.saveRecurrenceRule(USER_ID, {
        descriptionKey: key,
        isRecurring: prev?.isRecurring ?? current.isRecurring ?? false,
        isFixed: prev?.isFixed ?? current.isFixed ?? false,
        category,
      });
    }
    const seen = new Set<string>();
    for (const tx of all) {
      if (seen.has(tx.id) || tx.id === id) continue;
      seen.add(tx.id);
      if (!tx.categoryPending) continue;
      if (learned && normalizeDescription(tx.description) === key) {
        await repo.saveTxOverride(USER_ID, { ...tx, category, categoryPending: false, bankCategory: undefined });
        appliedTo += 1;
      } else {
        remainingPending += 1;
      }
    }
    return { transaction: updated, appliedTo, learned, remainingPending };
  }

  async deleteTransaction(id: string, ownerId?: string): Promise<void> {
    if (ownerId !== undefined && ownerId !== USER_ID) {
      throw new Error('Movimentação não encontrada.');
    }
    const repo = getRepository();
    const override = (await repo.listTxOverrides(USER_ID)).find((o) => o.id === id);
    if (isManualTransactionId(id)) {
      // Manual no mock vive como override; sem override, não existe.
      if (!override) throw new Error('Movimentação não encontrada.');
      await repo.deleteTransaction(USER_ID, id);
      return;
    }
    // Fictícia do modelo (simula importado) ou override dela: existe,
    // mas não é excluível — mesma recusa do provedor real.
    const month = id.split(':')[1];
    const exists =
      Boolean(override) ||
      (/^\d{4}-\d{2}$/.test(month ?? '') &&
        rawTransactionsFor(month).some((t) => t.id === id));
    if (!exists) throw new Error('Movimentação não encontrada.');
    throw new Error('Lançamento importado do banco não pode ser excluído aqui.');
  }

  async flagTransaction(
    id: string,
    flags: { isRecurring?: boolean; isFixed?: boolean },
  ): Promise<Transaction> {
    const month = id.split(':')[1];
    const tx = /^\d{4}-\d{2}$/.test(month ?? '')
      ? (await this.getTransactions(month)).find((t) => t.id === id)
      : (await getRepository().listTxOverrides(USER_ID)).find((t) => t.id === id);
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
        // Dia da fixa (§8.12): o dia em que a cobrança realmente cai
        // nos lançamentos que geraram a sugestão (modal) — nunca um
        // dia fixo inventado (antes: ?? 10, o vencimento de um cartão
        // específico). Sem lançamento casando, o vencimento do cartão.
        const dayCounts = new Map<number, number>();
        for (const t of txs) {
          if (normalizeDescription(t.description) !== normalizeDescription(suggestion.description)) continue;
          if ((t.cardId ?? undefined) !== (suggestion.cardId ?? undefined)) continue;
          const d = Number(t.date.slice(8, 10));
          if (d >= 1 && d <= 31) dayCounts.set(d, (dayCounts.get(d) ?? 0) + 1);
        }
        const modalDay = [...dayCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
        const paymentMethod =
          suggestion.channel === 'cartao' && !card ? 'debito' : suggestion.channel;
        bill = {
          id: `bill-${normalizeDescription(name).replace(/\s+/g, '-')}`,
          name,
          detail:
            paymentMethod === 'cartao'
              ? `Cartão · ${card?.name ?? ''}`.trim()
              : PAYMENT_METHOD_LABELS[paymentMethod],
          day: modalDay ?? (card && card.dueDay > 0 ? card.dueDay : 1),
          amount: suggestion.amount,
          paymentMethod,
          cardId: paymentMethod === 'cartao' ? suggestion.cardId : undefined,
          isFixed: true,
          isRecurring: true,
          source: 'suggestion',
          startMonth: [...suggestion.months].sort()[0] ?? ref,
          endMonth: null,
          skippedMonths: [],
        };
        await repo.upsertFixedBill(USER_ID, bill);
      }
    }
    return { suggestion, bill };
  }

  async getMonthSummary(month: MonthKey): Promise<MonthSummary> {
    const ds = await this.loadDataset(month, 2);
    return summaryFor(ds, month);
  }

  async getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]> {
    const ds = await this.loadDataset(fromMonth, months);
    return projectionFor(ds, fromMonth, months);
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
    const category = canonicalCategory(input.category);
    if (!category) throw new Error('Escolha uma das categorias padrão do Settle.');
    if (input.type !== 'DEBIT' && input.type !== 'CREDIT') {
      throw new Error('O tipo precisa ser receita ou despesa.');
    }
    if (
      input.channel !== undefined &&
      !['cartao', 'pix', 'boleto', 'debito'].includes(input.channel)
    ) {
      throw new Error('A origem precisa ser cartão, Pix, boleto ou débito.');
    }
    const instrument = await this.validateInstrument(input);
    const tx: Transaction = {
      id: `tx-manual-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      description,
      category,
      amount: Math.round(input.amount * 100) / 100,
      date: input.date,
      type: input.type,
      status: 'POSTED',
      paymentType: 'SINGLE',
      ...instrument,
      isRecurring: input.isRecurring ?? false,
      isFixed: input.isFixed ?? false,
      recurrenceSource:
        input.isRecurring !== undefined || input.isFixed !== undefined ? 'manual' : undefined,
      manual: true,
    };
    await getRepository().saveTxOverride(USER_ID, tx);
    return tx;
  }

  /** Contas do repositório em memória; manual com saldo derivado dos
   * lançamentos manuais (overrides) — mesma regra do provedor de banco. */
  async getAccounts(): Promise<AccountSummary[]> {
    const repo = getRepository();
    const rows = await repo.listAccounts(USER_ID);
    const accounts: AccountSummary[] = rows.map((a) => ({
      id: a.id, name: a.name, type: a.type, subtype: a.subtype, balance: a.balance,
      currencyCode: a.currencyCode, itemId: a.itemId, pluggyId: a.pluggyId || undefined,
    }));
    const overrides = await repo.listTxOverrides(USER_ID);
    const txs = mergeTransactions([], [], [], overrides);
    const today = todayISODate();
    return accounts.map((a) => {
      const decorated = decorateAccount(a);
      if (!decorated.manual) return decorated;
      return { ...decorated, balance: manualAccountBalance(a, txs, today) };
    });
  }

  async createAccount(input: {
    name: string;
    kind: ManualAccountKind;
    initialBalance?: number;
    dueDay: number;
  }): Promise<AccountSummary> {
    const name = input.name.trim();
    if (!name) throw new Error('Dê um nome para a conta (ex.: Conta corrente).');
    if (name.length > 60) throw new Error('O nome da conta é muito longo.');
    if (!['corrente', 'poupanca', 'carteira'].includes(input.kind)) {
      throw new Error('O tipo da conta precisa ser corrente, poupança ou carteira.');
    }
    const initialBalance = input.initialBalance ?? 0;
    if (!Number.isFinite(initialBalance)) {
      throw new Error('O saldo inicial precisa ser um número.');
    }
    if (!Number.isInteger(input.dueDay) || input.dueDay < 0 || input.dueDay > 31) {
      throw new Error('O dia do pagamento precisa ser de 1 a 31, ou na hora.');
    }
    const repo = getRepository();
    const existing = await repo.listAccounts(USER_ID);
    if (existing.some((a) => normalizeDescription(a.name) === normalizeDescription(name))) {
      throw new Error('Já existe uma conta com esse nome. Escolha outro nome.');
    }
    const row = await repo.upsertAccount(USER_ID, {
      userId: USER_ID,
      pluggyId: '',
      type: 'BANK',
      subtype: encodeManualSubtype(input.kind, input.dueDay),
      name,
      balance: Math.round(initialBalance * 100) / 100,
      currencyCode: 'BRL',
    });
    const account: AccountSummary = {
      id: row.id, name: row.name, type: row.type, subtype: row.subtype,
      balance: row.balance, currencyCode: row.currencyCode,
    };
    const overrides = await repo.listTxOverrides(USER_ID);
    const txs = mergeTransactions([], [], [], overrides);
    return {
      ...decorateAccount(account),
      balance: manualAccountBalance(account, txs, todayISODate()),
    };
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
