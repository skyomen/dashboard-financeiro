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
import { PAYMENT_METHOD_LABELS } from '@/lib/types';
import { validateProfilePatch } from '@/lib/profile';
import { addMonths, currentMonthKey } from '@/lib/month';
import { getRepository } from '@/lib/db/memory';
import {
  accountsForDisplay,
  applyFixedBillDeletion,
  billsActiveInMonth,
  validateFixedBillWindow,
  cardsWithRecurringCost,
  CATEGORY_COLORS,
  checklistFor,
  decorateAccount,
  descriptionHints,
  encodeManualSubtype,
  installmentsForMonth,
  manualAccountBalance,
  mergeTransactions,
  parseManualSubtype,
  projectionFor,
  round2,
  summaryFor,
  todayISODate,
  transactionsForExpenseMonth,
  type FinanceDataset,
  type ManualAccountKind,
} from '@/lib/data/engine';
import { detectRecurrences, normalizeDescription } from '@/lib/data/recurrence';
import {
  canonicalCategory,
  isLearnableDescriptionKey,
  nonExpenseLabel,
} from '@/lib/categories';

/** App de usuário único: userId fixo até existir login multiusuário. */
const USER_ID = 'default';

/**
 * Provedor que lê do banco (ou do repositório em memória quando não há
 * `DATABASE_URL`) — NUNCA das constantes fictícias do mock.
 *
 * Rodada 3, entrega 1 (performance + números se conversando): o dataset
 * base é carregado UMA vez por carregamento (`loadDataset`, uma consulta
 * por tabela, intervalo limitado) e o motor puro
 * (`src/lib/data/engine.ts`) calcula summary/faturas/categorias/
 * timeline/checklist/histórico/projeção em memória. Antes eram ~1.629
 * chamadas ao repositório por carregamento da Home (7 rotas em paralelo,
 * cada método recarregando cartões/fixas/parcelas/receita/transações, e
 * a projeção de 66 meses recarregando tudo mês a mês).
 *
 * Sem dados no banco, tudo é zero/vazio e a UI mostra estados vazios
 * honestos. Zero mock data, números nunca mentem.
 */
export class DbFinanceProvider implements FinanceProvider {
  private repo = getRepository();

  // ── Dataset base (uma consulta por tabela) ─────────────────────────────

  /**
   * Carrega o dataset para o mês de referência e o horizonte de projeção.
   * Intervalo de transações: de 8 meses antes do mês (histórico de 6
   * meses + ciclos de fatura que começam antes) até o fim do horizonte
   * (lançamentos futuros já feitos contam no committed do mês em que
   * vencem). O mês corrente entra sempre (custo recorrente do cartão).
   * Lançamentos de conta manual entram de qualquer data (saldo derivado).
   * `extras` = metas/patrimônio/conexões (só o bootstrap precisa).
   */
  private async loadDataset(
    month: MonthKey,
    projectionMonths: number,
    extras: 'none' | 'pluggy' | 'all',
  ): Promise<FinanceDataset> {
    const current = currentMonthKey();
    const fromMonth = addMonths(month, -8);
    const toMonth = addMonths(month, Math.max(1, Math.min(120, projectionMonths)));
    const [
      cards,
      accountRows,
      baseTxs,
      rules,
      flags,
      overrides,
      installmentDefs,
      fixedBills,
      revenueRows,
      categoryRows,
      pluggyItems,
      goals,
      physicalAssets,
      investmentPositions,
      suggestionResolutions,
    ] = await Promise.all([
      this.repo.listCards(USER_ID),
      this.repo.listAccounts(USER_ID),
      this.repo.listTransactionsRange(USER_ID, fromMonth, toMonth),
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
      this.repo.listTxOverrides(USER_ID),
      this.repo.listInstallmentDefs(USER_ID, fromMonth, toMonth),
      this.repo.listFixedBills(USER_ID, month),
      this.repo.listRevenues(USER_ID, fromMonth, toMonth),
      this.repo.listCategories(USER_ID),
      extras !== 'none' ? this.repo.listPluggyItems(USER_ID) : Promise.resolve([]),
      extras === 'all' ? this.repo.listCategoryGoals(USER_ID) : Promise.resolve([]),
      extras === 'all' ? this.repo.listPhysicalAssets(USER_ID) : Promise.resolve([]),
      extras === 'all'
        ? this.repo.listActiveInvestmentPositions(USER_ID)
        : Promise.resolve([]),
      extras === 'all'
        ? this.repo.listSuggestionResolutions(USER_ID)
        : Promise.resolve({ dismissed: [], confirmed: [] }),
    ]);

    const accounts: AccountSummary[] = accountRows.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      balance: a.balance,
      currencyCode: a.currencyCode,
      itemId: a.itemId,
      pluggyId: a.pluggyId || undefined,
      bankKey: a.bankKey,
      bankName: a.bankName,
      bankCode: a.bankCode,
    }));

    // Mês corrente fora do intervalo (mês selecionado longe): uma
    // consulta só daquele mês para o custo recorrente do cartão, sem
    // arrastar todo o histórico entre os dois meses.
    let allBase = baseTxs;
    if (current < fromMonth || current > toMonth) {
      const currentTxs = await this.repo.listTransactionsRange(USER_ID, current, current);
      const byId = new Map(allBase.map((t) => [t.id, t]));
      for (const tx of currentTxs) if (!byId.has(tx.id)) byId.set(tx.id, tx);
      allBase = [...byId.values()];
    }
    // Saldo de conta manual é derivado de todos os lançamentos dela —
    // os antigos (fora do intervalo) entram numa consulta só, e só
    // quando existe conta manual.
    const manualNames = accounts
      .filter((a) => parseManualSubtype(a.subtype))
      .map((a) => a.name);
    if (manualNames.length > 0) {
      const manualTxs = await this.repo.listTransactionsForAccountLabels(USER_ID, manualNames);
      const byId = new Map(baseTxs.map((t) => [t.id, t]));
      for (const tx of manualTxs) if (!byId.has(tx.id)) byId.set(tx.id, tx);
      allBase = [...byId.values()];
    }

    const categoryColors = new Map(CATEGORY_COLORS.map((c) => [c.name, c.color]));
    for (const cat of categoryRows) categoryColors.set(cat.name, cat.color);

    return {
      cards,
      accounts,
      transactions: mergeTransactions(allBase, rules, flags, overrides),
      installmentDefs,
      fixedBills,
      revenues: new Map(revenueRows.map((r) => [r.month, r.amount])),
      categoryColors,
      pluggyItems: pluggyItems.map((p) => ({
        status: p.status,
        connectorName: p.connectorName,
        itemId: p.itemId,
        lastSyncAt: p.lastSyncAt?.toISOString(),
      })),
      paidFixedIds: fixedBills.filter((b) => b.paid).map((b) => b.id),
      goals: goals.map((g) => ({ id: g.id, category: g.category, targetAmount: g.targetAmount })),
      physicalAssets: physicalAssets.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type as PhysicalAsset['type'],
        value: a.value,
      })),
      // Só os campos da tela (code/isin/CNPJ do emissor ficam no banco).
      investmentPositions: investmentPositions.map((pos) => ({
        id: pos.id,
        itemId: pos.itemId,
        name: pos.name,
        type: pos.type,
        subtype: pos.subtype,
        currencyCode: pos.currencyCode,
        balance: pos.balance,
        amount: pos.amount,
        amountOriginal: pos.amountOriginal,
        amountProfit: pos.amountProfit,
        amountWithdrawal: pos.amountWithdrawal,
        taxes: pos.taxes,
        taxes2: pos.taxes2,
        rate: pos.rate,
        rateType: pos.rateType,
        ratePeriodicity: pos.ratePeriodicity,
        fixedAnnualRate: pos.fixedAnnualRate,
        taxExempt: pos.taxExempt,
        issuer: pos.issuer,
        dueDate: pos.dueDate,
        purchaseDate: pos.purchaseDate,
        status: pos.status,
      })),
      dismissedSuggestions: suggestionResolutions.dismissed,
      confirmedSuggestions: suggestionResolutions.confirmed,
    };
  }

  private dashboardFrom(
    ds: FinanceDataset,
    month: MonthKey,
    projectionMonths: number,
  ): DashboardData & { isEmpty: boolean } {
    const summary = summaryFor(ds, month);
    const installments = installmentsForMonth(ds, month);
    const fixedBills = billsActiveInMonth(ds.fixedBills, month).filter((b) => b.isFixed);
    const monthTxs = transactionsForExpenseMonth(ds, month);
    const isEmpty =
      ds.cards.length === 0 &&
      ds.accounts.length === 0 &&
      installments.length === 0 &&
      fixedBills.length === 0 &&
      monthTxs.length === 0 &&
      summary.revenue === 0 &&
      summary.totalToPay === 0;
    return {
      summary,
      cards: cardsWithRecurringCost(ds, currentMonthKey()),
      installments,
      fixedBills,
      projection: projectionFor(ds, month, projectionMonths),
      checklist: checklistFor(ds, month, currentMonthKey()),
      isEmpty,
    };
  }

  async getBootstrap(month: MonthKey): Promise<BootstrapData> {
    const ds = await this.loadDataset(month, 66, 'all');
    const dashboard = this.dashboardFrom(ds, month, 66);
    // Movimentações pelo ciclo (§8.9): despesa de cartão do ciclo
    // consumido no mês; receita/conta pelo lançamento. Fonte única
    // no motor — a soma fecha com o Total despesas da Home.
    const transactions = transactionsForExpenseMonth(ds, month);
    const suggestions = this.suggestionsFrom(ds, month).filter(
      (s) =>
        !ds.dismissedSuggestions.includes(s.id) && !ds.confirmedSuggestions.includes(s.id),
    );
    // Hints só dos últimos 6 meses, teto de 50 descrições distintas.
    const hintFrom = addMonths(month, -5);
    const hints = descriptionHints(
      ds.transactions.filter((t) => t.date.slice(0, 7) >= hintFrom && t.date.slice(0, 7) <= month),
      50,
    );
    // Não-despesa reconhecida (§8.14) não pede categorização: ela já
    // está explicada como "não soma" na lista.
    const pendingAll = ds.transactions.filter(
      (t) => t.categoryPending && !nonExpenseLabel(t),
    );
    return {
      ...dashboard,
      month,
      transactions,
      pendingCategorization: pendingAll.slice(0, 300),
      pendingCategorizationCount: pendingAll.length,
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
      descriptionHints: hints,
    };
  }

  async getDashboard(
    month: MonthKey,
    projectionMonths: number,
  ): Promise<DashboardData & { isEmpty: boolean }> {
    const ds = await this.loadDataset(month, projectionMonths, 'pluggy');
    return this.dashboardFrom(ds, month, projectionMonths);
  }

  async getMonthSummary(month: MonthKey): Promise<MonthSummary> {
    const ds = await this.loadDataset(month, 2, 'none');
    return summaryFor(ds, month);
  }

  async getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]> {
    const ds = await this.loadDataset(fromMonth, months, 'none');
    return projectionFor(ds, fromMonth, months);
  }

  async getClosingChecklist(month: MonthKey): Promise<ClosingChecklistItem[]> {
    const ds = await this.loadDataset(month, 2, 'pluggy');
    return checklistFor(ds, month, currentMonthKey());
  }

  // ── Cartões ────────────────────────────────────────────────────────────

  async getCards(): Promise<Card[]> {
    const [cards, txs, accounts] = await Promise.all([
      this.repo.listCards(USER_ID),
      this.getTransactions(currentMonthKey()),
      this.repo.listAccounts(USER_ID),
    ]);
    const recByCard = new Map<string, number>();
    for (const tx of txs) {
      if (tx.type === 'DEBIT' && tx.isRecurring && tx.cardId) {
        recByCard.set(tx.cardId, round2((recByCard.get(tx.cardId) ?? 0) + tx.amount));
      }
    }
    const connectedIds = new Set(
      accounts.filter((a) => a.pluggyId).map((a) => a.pluggyId),
    );
    return cards.map((c) => ({
      ...c,
      recurringCost: recByCard.get(c.id) ?? 0,
      connected: c.connected ?? connectedIds.has(c.id),
    }));
  }

  async updateCard(
    id: string,
    patch: Partial<{ closeDay: number; dueDay: number }>,
  ): Promise<Card> {
    const cards = await this.repo.listCards(USER_ID);
    const current = cards.find((c) => c.id === id);
    if (!current) throw new Error('Cartão não encontrado.');
    // Cartão conectado: fechamento/vencimento vêm do banco — a UI nem
    // oferece edição, e o servidor também recusa (defesa em profundidade).
    const accounts = await this.repo.listAccounts(USER_ID);
    if (accounts.some((a) => a.pluggyId && a.pluggyId === id)) {
      throw new Error(
        'Este cartão é conectado via Open Finance: o fechamento e o vencimento vêm do banco e não são editáveis aqui.',
      );
    }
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
    await this.repo.upsertCard(USER_ID, next);
    return next;
  }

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
    await this.repo.upsertCard(USER_ID, card);
    return card;
  }

  // ── Parcelas e contas fixas ────────────────────────────────────────────

  async getInstallments(month: MonthKey): Promise<Installment[]> {
    return this.repo.listInstallments(USER_ID, month);
  }

  async getFixedBills(month: MonthKey): Promise<FixedBill[]> {
    return billsActiveInMonth(await this.repo.listFixedBills(USER_ID, month), month).filter(
      (b) => b.isFixed,
    );
  }

  async listBills(month: MonthKey): Promise<{ fixed: FixedBill[]; recurringOnly: FixedBill[] }> {
    const all = billsActiveInMonth(await this.repo.listFixedBills(USER_ID, month), month);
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
    // Cadastro novo nasce no mês informado (o selecionado na tela) e
    // não reescreve meses anteriores; prazo é opcional (§8.13).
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
    const cards = await this.repo.listCards(USER_ID);
    // Fixa no cartão exige o cartão (§8.14): sem cardId ela não tem
    // fatura onde cair e inflava o compromisso.
    if (input.paymentMethod === 'cartao' && !input.cardId) {
      throw new Error('Escolha o cartão dessa conta.');
    }
    if (input.paymentMethod === 'cartao' && input.cardId && !cards.some((c) => c.id === input.cardId)) {
      throw new Error('Cartão não encontrado.');
    }
    const bill: FixedBill = {
      id: `bill-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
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
    await this.repo.upsertFixedBill(USER_ID, bill);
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
    const all = await this.repo.listFixedBills(USER_ID, currentMonthKey());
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
    if (next.paymentMethod === 'cartao' && !next.cardId) {
      throw new Error('Escolha o cartão dessa conta.');
    }
    if (next.paymentMethod === 'cartao' && next.cardId) {
      const cards = await this.repo.listCards(USER_ID);
      if (!cards.some((c) => c.id === next.cardId)) throw new Error('Cartão não encontrado.');
    }
    next.name = next.name.trim();
    next.amount = Math.round(next.amount * 100) / 100;
    if (next.paymentMethod !== 'cartao') next.cardId = undefined;
    await this.repo.upsertFixedBill(USER_ID, next);
    return next;
  }

  async deleteFixedBill(
    id: string,
    scope?: 'month' | 'fromMonth',
    month?: MonthKey,
  ): Promise<void> {
    const all = await this.repo.listFixedBills(USER_ID, currentMonthKey());
    const current = all.find((b) => b.id === id);
    if (!current) throw new Error('Conta não encontrada.');
    if (!scope) {
      await this.repo.deleteFixedBill(USER_ID, id);
      return;
    }
    // Exclusão com escopo (§8.13): só o mês, ou dele em diante sem
    // tocar nos passados. Sem ocorrência restante, o registro some.
    const fromMonth = month ?? currentMonthKey();
    validateFixedBillWindow(fromMonth, null);
    const next = applyFixedBillDeletion(current, scope, fromMonth);
    if (!next) await this.repo.deleteFixedBill(USER_ID, id);
    else await this.repo.upsertFixedBill(USER_ID, next);
  }

  // ── Movimentações e recorrência ────────────────────────────────────────

  async getTransactions(month: MonthKey): Promise<Transaction[]> {
    const [base, rules, flags, overrides] = await Promise.all([
      this.repo.listTransactions(USER_ID, month),
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
      this.repo.listTxOverrides(USER_ID),
    ]);
    return mergeTransactions(base, rules, flags, overrides).filter((t) =>
      t.date.startsWith(month),
    );
  }

  private suggestionsFrom(ds: FinanceDataset, month: MonthKey): RecurrenceSuggestion[] {
    const from = addMonths(month, -5);
    const txs = ds.transactions.filter((t) => {
      const m = t.date.slice(0, 7);
      return m >= from && m <= month;
    });
    return detectRecurrences(txs);
  }

  async getRecurrenceSuggestions(month: MonthKey): Promise<RecurrenceSuggestion[]> {
    const [base, rules, flags, overrides, resolutions] = await Promise.all([
      this.repo.listTransactionsRange(USER_ID, addMonths(month, -5), month),
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
      this.repo.listTxOverrides(USER_ID),
      this.repo.listSuggestionResolutions(USER_ID),
    ]);
    const { dismissed, confirmed } = resolutions;
    const txs = mergeTransactions(base, rules, flags, overrides).filter((t) => {
      const m = t.date.slice(0, 7);
      return m >= addMonths(month, -5) && m <= month;
    });
    return detectRecurrences(txs).filter(
      (s) => !dismissed.includes(s.id) && !confirmed.includes(s.id),
    );
  }

  private async findTransaction(id: string): Promise<Transaction> {
    const [overrides, base] = await Promise.all([
      this.repo.listTxOverrides(USER_ID),
      this.repo.getTransactionById(USER_ID, id),
    ]);
    const override = overrides.find((o) => o.id === id);
    const current = override ?? base;
    if (!current) throw new Error('Movimentação não encontrada.');
    const [rules, flags] = await Promise.all([
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
    ]);
    return mergeTransactions(base ? [base] : [], rules, flags, overrides).find(
      (t) => t.id === id,
    ) as Transaction;
  }

  /**
   * Valida o instrumento (cartão ou conta) de um lançamento e devolve os
   * campos coerentes. Sem nenhum cartão/conta cadastrado, ou sem
   * instrumento válido, o lançamento é recusado com mensagem amigável —
   * lançamento órfão novo não nasce mais (o legado continua contando nos
   * totais e, ao editar, exige escolher cartão/conta).
   */
  private async validateInstrument(input: {
    cardId?: string;
    channel?: PaymentMethod;
    accountLabel?: string;
  }): Promise<{ cardId?: string; channel: PaymentMethod; accountLabel?: string }> {
    // Só a lista do instrumento escolhido (§8.17): antes cartões E
    // contas eram listados em toda criação/edição — com
    // connection_limit=1, uma ida a mais na fila por salvamento. A
    // recusa "sem nenhum instrumento cadastrado" continua valendo:
    // lista vazia do lado escolhido + nenhum instrumento válido cai
    // nas mesmas mensagens de escolha abaixo; o caso totalmente
    // vazio é conferido só quando o lado escolhido está vazio.
    const wantsCard =
      input.channel === 'cartao' || (input.channel === undefined && Boolean(input.cardId));
    if (wantsCard) {
      if (!input.cardId) throw new Error('Escolha um cartão para este lançamento.');
      const cards = await this.repo.listCards(USER_ID);
      if (!cards.some((c) => c.id === input.cardId)) {
        const accountRows = await this.repo.listAccounts(USER_ID);
        if (
          cards.length === 0 &&
          !accountRows.some((a) => (a.currencyCode || 'BRL') === 'BRL')
        ) {
          throw new Error(
            'Cadastre um cartão ou uma conta antes de lançar uma movimentação.',
          );
        }
        throw new Error('Cartão não encontrado.');
      }
      return { cardId: input.cardId, channel: 'cartao', accountLabel: undefined };
    }
    const accountRows = await this.repo.listAccounts(USER_ID);
    const brlAccounts = accountRows.filter((a) => (a.currencyCode || 'BRL') === 'BRL');
    const label = input.accountLabel?.trim();
    if (!label) {
      // Sem instrumento escolhido E sem nada cadastrado: a mensagem é
      // a de cadastro (a consulta extra só acontece neste erro).
      if (brlAccounts.length === 0 && (await this.repo.listCards(USER_ID)).length === 0) {
        throw new Error(
          'Cadastre um cartão ou uma conta antes de lançar uma movimentação.',
        );
      }
      throw new Error('Escolha um cartão ou uma conta para este lançamento.');
    }
    const account = brlAccounts.find((a) => a.name === label);
    if (!account) {
      if (brlAccounts.length === 0) {
        const cards = await this.repo.listCards(USER_ID);
        if (cards.length === 0) {
          throw new Error(
            'Cadastre um cartão ou uma conta antes de lançar uma movimentação.',
          );
        }
      }
      throw new Error('Conta não encontrada. Escolha uma conta cadastrada.');
    }
    const channel =
      input.channel && input.channel !== 'cartao'
        ? input.channel
        : parseManualSubtype(account.subtype)
          ? 'pix'
          : 'debito';
    return { cardId: undefined, channel, accountLabel: account.name };
  }

  /** Aprende descrição→categoria (tarefa 7) sem apagar flags da regra. */
  private async learnCategory(
    description: string,
    category: string,
    fallback?: { isRecurring?: boolean; isFixed?: boolean },
  ): Promise<boolean> {
    const key = normalizeDescription(description);
    if (!isLearnableDescriptionKey(key)) return false;
    const prev = await this.repo.getRecurrenceRule(USER_ID, key);
    await this.repo.saveRecurrenceRule(USER_ID, {
      descriptionKey: key,
      isRecurring: prev?.isRecurring ?? fallback?.isRecurring ?? false,
      isFixed: prev?.isFixed ?? fallback?.isFixed ?? false,
      category,
    });
    return true;
  }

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
    if (!category) {
      throw new Error('Escolha uma das categorias padrão do Settle.');
    }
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
    await this.repo.upsertTransactions(USER_ID, [tx]);
    await this.learnCategory(description, category, {
      isRecurring: tx.isRecurring,
      isFixed: tx.isFixed,
    });
    if (input.isRecurring !== undefined || input.isFixed !== undefined) {
      await this.repo.saveTxFlag(USER_ID, {
        txId: tx.id,
        isRecurring: tx.isRecurring,
        isFixed: tx.isFixed,
      });
      await this.repo.saveRecurrenceRule(USER_ID, {
        descriptionKey: normalizeDescription(description),
        isRecurring: tx.isRecurring ?? false,
        isFixed: tx.isFixed ?? false,
      });
    }
    return tx;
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
    const current = await this.findTransaction(id);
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
    // Instrumento resultante: o patch manda; sem patch de instrumento,
    // vale o atual — órfão legado ou rótulo desconhecido é recusado aqui,
    // obrigando a escolher cartão/conta na edição.
    const instrumentPatch =
      patch.channel !== undefined || patch.cardId !== undefined || patch.accountLabel !== undefined;
    const instrument = await this.validateInstrument(
      instrumentPatch
        ? {
            cardId: patch.cardId,
            channel: patch.channel,
            accountLabel: patch.accountLabel,
          }
        : {
            cardId: current.cardId,
            channel: current.channel,
            accountLabel: current.accountLabel,
          },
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
    await this.repo.saveTxOverride(USER_ID, updated);
    if (patch.category !== undefined) {
      await this.learnCategory(updated.description, updated.category, {
        isRecurring: updated.isRecurring,
        isFixed: updated.isFixed,
      });
    }
    if (patch.isRecurring !== undefined || patch.isFixed !== undefined) {
      await this.repo.saveTxFlag(USER_ID, {
        txId: id,
        isRecurring: updated.isRecurring,
        isFixed: updated.isFixed,
      });
      await this.repo.saveRecurrenceRule(USER_ID, {
        descriptionKey: normalizeDescription(updated.description),
        isRecurring: updated.isRecurring ?? false,
        isFixed: updated.isFixed ?? false,
      });
    }
    return updated;
  }

  async categorizeTransaction(id: string, categoryInput: string): Promise<CategorizeResult> {
    const category = canonicalCategory(categoryInput);
    if (!category) {
      throw new Error('Escolha uma das categorias padrão do Settle.');
    }
    const current = await this.findTransaction(id);
    const key = normalizeDescription(current.description);
    const learned = isLearnableDescriptionKey(key);

    // Estado da fila ANTES da escolha (janela do sync: 12 meses para
    // trás, 12 para frente; uma consulta de intervalo por escolha):
    // iguais pendentes saem junto, sem pedir um por um o mesmo
    // estabelecimento.
    const ref = currentMonthKey();
    const [base, rules, flags, overrides] = await Promise.all([
      this.repo.listTransactionsRange(USER_ID, addMonths(ref, -12), addMonths(ref, 12)),
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
      this.repo.listTxOverrides(USER_ID),
    ]);
    const merged = mergeTransactions(base, rules, flags, overrides);
    const equals = learned
      ? merged.filter(
          (tx) =>
            tx.id !== id &&
            tx.categoryPending &&
            normalizeDescription(tx.description) === key,
        )
      : [];
    const remainingPending =
      merged.filter((tx) => tx.categoryPending && tx.id !== id).length - equals.length;

    // Classificação, não edição do dado bancário: preserva tudo do
    // lançamento (valor, data, instrumento — mesmo rótulo desconhecido)
    // e grava a escolha como override, que vence sync e regra. Os
    // iguais ganham override próprio: persistem mesmo antes da
    // migração da coluna da regra.
    const updated: Transaction = {
      ...current,
      category,
      categoryPending: false,
      bankCategory: undefined,
    };
    // Um lote só (§8.17): o escolhido + os iguais, sem um upsert
    // aguardado por lançamento.
    await this.repo.saveTxOverrides(USER_ID, [
      updated,
      ...equals.map((tx) => ({
        ...tx,
        category,
        categoryPending: false,
        bankCategory: undefined,
      })),
    ]);
    if (learned) {
      await this.learnCategory(current.description, category, {
        isRecurring: current.isRecurring,
        isFixed: current.isFixed,
      });
    }
    return { transaction: updated, appliedTo: equals.length, learned, remainingPending };
  }

  async deleteTransaction(id: string, ownerId?: string): Promise<void> {
    // Dono: os dados da casa são do usuário 'default'; sessão de outro
    // usuário não enxerga o lançamento (404 sem vazar existência).
    if (ownerId !== undefined && ownerId !== USER_ID) {
      throw new Error('Movimentação não encontrada.');
    }
    const [base, overrides] = await Promise.all([
      this.repo.getTransactionById(USER_ID, id),
      this.repo.listTxOverrides(USER_ID),
    ]);
    const override = overrides.find((o) => o.id === id);
    if (!base && !override) throw new Error('Movimentação não encontrada.');
    // Só manual exclui. A origem vem da linha base quando ela existe
    // (override de importado continua importado); override sozinho
    // deriva do id. Importado é recusado, nunca apagado por aqui —
    // ele volta no próximo sync e a exclusão seria mentira.
    const manual = base ? base.manual === true : override?.manual === true;
    if (!manual) {
      throw new Error('Lançamento importado do banco não pode ser excluído aqui.');
    }
    // Apaga lançamento + override + flag daquele id. A regra aprendida
    // genérica (por descrição) fica: classifica os próximos iguais.
    await this.repo.deleteTransaction(USER_ID, id);
  }

  async flagTransaction(
    id: string,
    flags: { isRecurring?: boolean; isFixed?: boolean },
  ): Promise<Transaction> {
    const tx = await this.findTransaction(id);
    await this.repo.saveTxFlag(USER_ID, { txId: id, ...flags });
    await this.repo.saveRecurrenceRule(USER_ID, {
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
    const ref = currentMonthKey();
    const [base, rules, flags, overrides] = await Promise.all([
      this.repo.listTransactionsRange(USER_ID, addMonths(ref, -5), ref),
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
      this.repo.listTxOverrides(USER_ID),
    ]);
    const txs = mergeTransactions(base, rules, flags, overrides);
    const suggestion = detectRecurrences(txs).find((s) => s.id === id);
    if (!suggestion) throw new Error('Sugestão não encontrada.');
    if (action === 'dismiss') {
      await this.repo.dismissSuggestion(USER_ID, id);
      return { suggestion, bill: null };
    }
    await this.repo.confirmSuggestion(USER_ID, id);
    const isFixed = kind === 'fixed';
    await this.repo.saveRecurrenceRule(USER_ID, {
      descriptionKey: normalizeDescription(suggestion.description),
      isRecurring: true,
      isFixed,
    });
    let bill: FixedBill | null = null;
    if (isFixed) {
      const name = suggestion.description.split('·')[0].trim();
      const existing = (await this.repo.listFixedBills(USER_ID, ref)).find(
        (b) => normalizeDescription(b.name) === normalizeDescription(name),
      );
      if (!existing) {
        const cards = await this.repo.listCards(USER_ID);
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
        // Sugestão 'cartao' sem cartão resolvido (§8.14) vira débito
        // em conta — nunca fixa de cartão órfã de novo.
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
          // A cobrança já existia nos meses detectados: a ocorrência
          // nasce ali (lançamento real casa e não dobra), sem prazo.
          startMonth: [...suggestion.months].sort()[0] ?? ref,
          endMonth: null,
          skippedMonths: [],
        };
        await this.repo.upsertFixedBill(USER_ID, bill);
      }
    }
    return { suggestion, bill };
  }

  // ── Contas (conectadas + manuais) ──────────────────────────────────────

  async getAccounts(): Promise<AccountSummary[]> {
    const rows = await this.repo.listAccounts(USER_ID);
    const accounts: AccountSummary[] = rows.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      balance: a.balance,
      currencyCode: a.currencyCode,
      itemId: a.itemId,
      pluggyId: a.pluggyId || undefined,
      bankKey: a.bankKey,
      bankName: a.bankName,
      bankCode: a.bankCode,
    }));
    const manualNames = accounts
      .filter((a) => parseManualSubtype(a.subtype))
      .map((a) => a.name);
    if (manualNames.length === 0) return accounts.map(decorateAccount);
    const [base, overrides] = await Promise.all([
      this.repo.listTransactionsForAccountLabels(USER_ID, manualNames),
      this.repo.listTxOverrides(USER_ID),
    ]);
    const txs = mergeTransactions(base, [], [], overrides);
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
    const existing = await this.repo.listAccounts(USER_ID);
    // O lançamento liga na conta pelo nome (accountLabel): nome repetido
    // misturaria os lançamentos de duas contas. Rejeita, não desambigua.
    if (
      existing.some(
        (a) => normalizeDescription(a.name) === normalizeDescription(name),
      )
    ) {
      throw new Error('Já existe uma conta com esse nome. Escolha outro nome.');
    }
    const row = await this.repo.upsertAccount(USER_ID, {
      userId: USER_ID,
      pluggyId: '',
      type: 'BANK',
      subtype: encodeManualSubtype(input.kind, input.dueDay),
      name,
      balance: Math.round(initialBalance * 100) / 100,
      currencyCode: 'BRL',
    });
    const account: AccountSummary = {
      id: row.id,
      name: row.name,
      type: row.type,
      subtype: row.subtype,
      balance: row.balance,
      currencyCode: row.currencyCode,
    };
    // Lançamentos órfãos com este rótulo passam a ser desta conta: o
    // saldo devolvido já nasce derivado deles, sem fingir o inicial.
    const [base, overrides] = await Promise.all([
      this.repo.listTransactionsForAccountLabels(USER_ID, [name]),
      this.repo.listTxOverrides(USER_ID),
    ]);
    const txs = mergeTransactions(base, [], [], overrides);
    return {
      ...decorateAccount(account),
      balance: manualAccountBalance(account, txs, todayISODate()),
    };
  }

  // ── Metas, patrimônio, perfil ──────────────────────────────────────────

  async getCategoryGoals(): Promise<CategoryGoal[]> {
    const rows = await this.repo.listCategoryGoals(USER_ID);
    return rows.map((g) => ({ id: g.id, category: g.category, targetAmount: g.targetAmount }));
  }

  async setCategoryGoal(category: string, targetAmount: number): Promise<CategoryGoal> {
    const name = category.trim();
    if (!name) throw new Error('Informe a categoria da meta.');
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      throw new Error('A meta precisa ser maior que zero.');
    }
    const row = await this.repo.upsertCategoryGoal(USER_ID, {
      category: name,
      targetAmount: Math.round(targetAmount * 100) / 100,
    });
    return { id: row.id, category: row.category, targetAmount: row.targetAmount };
  }

  async updateCategoryGoal(id: string, targetAmount: number): Promise<CategoryGoal> {
    const current = (await this.repo.listCategoryGoals(USER_ID)).find((g) => g.id === id);
    if (!current) throw new Error('Meta não encontrada.');
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      throw new Error('A meta precisa ser maior que zero.');
    }
    const row = await this.repo.upsertCategoryGoal(USER_ID, {
      category: current.category,
      targetAmount: Math.round(targetAmount * 100) / 100,
    });
    return { id: row.id, category: row.category, targetAmount: row.targetAmount };
  }

  async listPhysicalAssets(): Promise<PhysicalAsset[]> {
    const rows = await this.repo.listPhysicalAssets(USER_ID);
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
    const row = await this.repo.createPhysicalAsset(USER_ID, {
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
    const all = await this.repo.listPhysicalAssets(USER_ID);
    if (!all.some((a) => a.id === id)) throw new Error('Bem não encontrado.');
    await this.repo.deletePhysicalAsset(USER_ID, id);
  }

  async getProfile(): Promise<UserProfile> {
    return this.repo.getProfile(USER_ID);
  }

  async updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const valid = validateProfilePatch(patch);
    return this.repo.updateProfile(USER_ID, valid);
  }
}
