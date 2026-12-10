import type { FinanceProvider } from '@/lib/data/provider';
import type {
  AccountSummary,
  Card,
  CategoryGoal,
  ClosingChecklistItem,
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
import {
  addMonths,
  currentMonthKey,
  formatBRL,
  monthLabel,
} from '@/lib/month';
import { getRepository } from '@/lib/db/memory';
import {
  buildTimeline,
  categoriesFor,
  CATEGORIES,
  dueTotals,
  historyFor,
  installmentsFor,
  invoiceDetailFor,
  round2,
} from '@/lib/data/mock';
import { detectRecurrences, normalizeDescription } from '@/lib/data/recurrence';

/** App de usuário único: userId fixo até existir login multiusuário. */
const USER_ID = 'default';

/**
 * Provedor que lê do banco (ou do repositório em memória quando não há
 * `DATABASE_URL`) — NUNCA das constantes fictícias do mock.
 *
 * Sem dados no banco, tudo é zero/vazio e a UI mostra estados vazios
 * honestos: a receita é 0 quando não há receita registrada, a projeção
 * projeta 0, e o checklist deriva só do que existe de fato. Não há custo
 * anual fictício de julho nem jitter de receita: sem dados, o mês projeta 0.
 *
 * A matemática (ciclo de faturamento, linha do tempo, projeção, detecção
 * de recorrência) é a mesma do mock — reaproveitada de src/lib/data/mock.ts.
 */

// Dia do mês em que a receita é recebida (dia 5: paga os vencimentos do mês).
const INCOME_DAY = 5;
/** Meses de histórico no início da janela de projeção. */
const PROJECTION_PAST_MONTHS = 6;

type InstallmentDef = Omit<Installment, 'current' | 'remainingAmount'>;

export class DbFinanceProvider implements FinanceProvider {
  private repo = getRepository();

  // ── Leitura base ───────────────────────────────────────────────────────

  async getCards(): Promise<Card[]> {
    const cards = await this.repo.listCards(USER_ID);
    // Custo recorrente do cartão: soma das transações confirmadas como
    // recorrentes nele no mês corrente (derivado, nunca valor fixo).
    const txs = await this.getTransactions(currentMonthKey());
    const recByCard = new Map<string, number>();
    for (const tx of txs) {
      if (tx.type === 'DEBIT' && tx.isRecurring && tx.cardId) {
        recByCard.set(tx.cardId, round2((recByCard.get(tx.cardId) ?? 0) + tx.amount));
      }
    }
    return cards.map((c) => ({ ...c, recurringCost: recByCard.get(c.id) ?? 0 }));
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
    await this.repo.upsertCard(USER_ID, next);
    return next;
  }

  /** Definições de parcelamento ativas perto do mês (o ciclo pode começar
   * no mês anterior: uma cobrança do mês anterior cai na fatura deste mês). */
  private async installmentDefsFor(month: MonthKey): Promise<InstallmentDef[]> {
    const [prev, cur] = await Promise.all([
      this.repo.listInstallments(USER_ID, addMonths(month, -1)),
      this.repo.listInstallments(USER_ID, month),
    ]);
    const byId = new Map<string, InstallmentDef>();
    for (const inst of [...prev, ...cur]) byId.set(inst.id, inst);
    return [...byId.values()];
  }

  async getInstallments(month: MonthKey): Promise<Installment[]> {
    return this.repo.listInstallments(USER_ID, month);
  }

  /** Contas fixas do mês (isFixed) — é o que alimenta o total de fixas do
   * resumo e a projeção. O `paid` vem de FixedBillPayment. */
  async getFixedBills(month: MonthKey): Promise<FixedBill[]> {
    return (await this.repo.listFixedBills(USER_ID, month)).filter((b) => b.isFixed);
  }

  /** Contas fixas + recorrentes sem valor fixo, para a página de Contas. */
  async listBills(month: MonthKey): Promise<{ fixed: FixedBill[]; recurringOnly: FixedBill[] }> {
    const all = await this.repo.listFixedBills(USER_ID, month);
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
    next.name = next.name.trim();
    next.amount = Math.round(next.amount * 100) / 100;
    if (next.paymentMethod !== 'cartao') next.cardId = undefined;
    await this.repo.upsertFixedBill(USER_ID, next);
    return next;
  }

  async deleteFixedBill(id: string): Promise<void> {
    const all = await this.repo.listFixedBills(USER_ID, currentMonthKey());
    if (!all.some((b) => b.id === id)) throw new Error('Conta não encontrada.');
    await this.repo.deleteFixedBill(USER_ID, id);
  }

  // ── Movimentações e recorrência (camadas 1 e 2) ──

  /** Mescla base + override + regra aprendida + flag manual, com a mesma
   * precedência do mock: flag manual > override > regra aprendida > base. */
  private async mergedTransactions(month: MonthKey): Promise<Transaction[]> {
    const [base, rules, flags, overrides] = await Promise.all([
      this.repo.listTransactions(USER_ID, month),
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
      this.repo.listTxOverrides(USER_ID),
    ]);
    const ruleByKey = new Map(rules.map((r) => [r.descriptionKey, r]));
    const flagById = new Map(flags.map((f) => [f.txId, f]));
    const overrideById = new Map(overrides.map((o) => [o.id, o]));
    const apply = (tx: Transaction): Transaction => {
      const rule = ruleByKey.get(normalizeDescription(tx.description));
      const flag = flagById.get(tx.id);
      // A flag manual vence o override; o override vence a regra.
      const isRecurring =
        flag?.isRecurring ?? tx.isRecurring ?? rule?.isRecurring ?? false;
      const isFixed = flag?.isFixed ?? tx.isFixed ?? rule?.isFixed ?? false;
      const recurrenceSource = flag ? 'manual' : rule ? 'learned' : tx.recurrenceSource;
      return { ...tx, isRecurring, isFixed, recurrenceSource };
    };
    const out: Transaction[] = [];
    for (const tx of base) {
      const ov = overrideById.get(tx.id);
      // A edição mudou a data para outro mês: o lançamento sai deste mês.
      if (ov && !ov.date.startsWith(month)) continue;
      out.push(apply(ov ?? tx));
    }
    // Overrides cuja data entrou neste mês vindos de outro mês (a edição
    // mudou a data): o lançamento passa a aparecer aqui.
    for (const ov of overrides) {
      if (!ov.date.startsWith(month)) continue;
      if (out.some((t) => t.id === ov.id)) continue;
      out.push(apply(ov));
    }
    // Ordem padrão da tabela: por data de lançamento, os mais recentes
    // primeiro — é a ordem em que os lançamentos chegam da Pluggy.
    out.sort(
      (a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description, 'pt-BR'),
    );
    return out;
  }

  async getTransactions(month: MonthKey): Promise<Transaction[]> {
    return this.mergedTransactions(month);
  }

  /** A versão atual de uma movimentação, por id direto — sem extrair o
   * mês do id (ids reais da Pluggy não carregam o mês). */
  private async findTransaction(id: string): Promise<Transaction> {
    const [override, base] = await Promise.all([
      this.repo.listTxOverrides(USER_ID).then((ovs) => ovs.find((o) => o.id === id)),
      this.repo.getTransactionById(USER_ID, id),
    ]);
    const current = override ?? base;
    if (!current) throw new Error('Movimentação não encontrada.');
    const [rules, flags] = await Promise.all([
      this.repo.listRecurrenceRules(USER_ID),
      this.repo.listTxFlags(USER_ID),
    ]);
    const rule = rules.find((r) => r.descriptionKey === normalizeDescription(current.description));
    const flag = flags.find((f) => f.txId === id);
    return {
      ...current,
      isRecurring:
        flag?.isRecurring ?? current.isRecurring ?? rule?.isRecurring ?? false,
      isFixed: flag?.isFixed ?? current.isFixed ?? rule?.isFixed ?? false,
      recurrenceSource: flag ? 'manual' : rule ? 'learned' : current.recurrenceSource,
    };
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
    await this.repo.saveTxOverride(USER_ID, updated);
    // Mudança de marcador: salvar flag e aprender a regra com a descrição
    // nova, como faz flagTransaction.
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

  async getRecurrenceSuggestions(month: MonthKey): Promise<RecurrenceSuggestion[]> {
    const months: MonthKey[] = [];
    for (let i = 5; i >= 0; i--) months.push(addMonths(month, -i));
    const txs: Transaction[] = [];
    for (const m of months) txs.push(...(await this.getTransactions(m)));
    const [dismissed, confirmed] = await Promise.all([
      this.repo.listDismissedSuggestions(USER_ID),
      this.repo.listConfirmedSuggestions(USER_ID),
    ]);
    return detectRecurrences(txs).filter(
      (s) => !dismissed.includes(s.id) && !confirmed.includes(s.id),
    );
  }

  async flagTransaction(
    id: string,
    flags: { isRecurring?: boolean; isFixed?: boolean },
  ): Promise<Transaction> {
    const tx = await this.findTransaction(id);
    await this.repo.saveTxFlag(USER_ID, { txId: id, ...flags });
    // Aprende a regra: próximas movimentações com a mesma descrição já
    // chegam classificadas sozinhas.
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
    // Regenera sem filtrar resolvidas, a partir das transações do banco
    // dos últimos 6 meses, para achar a sugestão pelo id.
    const months: MonthKey[] = [];
    const ref = currentMonthKey();
    for (let i = 5; i >= 0; i--) months.push(addMonths(ref, -i));
    const txs: Transaction[] = [];
    for (const m of months) txs.push(...(await this.getTransactions(m)));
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
      // Conta fixa: cria o registro, salvo se já existir uma conta com o
      // mesmo nome.
      const name = suggestion.description.split('·')[0].trim();
      const existing = (await this.repo.listFixedBills(USER_ID, ref)).find(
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
        await this.repo.upsertFixedBill(USER_ID, bill);
      }
    }
    return { suggestion, bill };
  }

  // ── Versão 2 (Fase 0) ──

  /** Cria um lançamento manual. É uma Transaction real (não override). */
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
    const cards = await this.getCards();
    if (input.channel === 'cartao' && input.cardId && !cards.some((c) => c.id === input.cardId)) {
      throw new Error('Cartão não encontrado.');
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
    await this.repo.upsertTransactions(USER_ID, [tx]);
    // Marcadores explícitos: aprende a regra, como nas marcações manuais.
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

  /** Saldos persistidos das contas (banco). Sem contas: []. */
  async getAccounts(): Promise<AccountSummary[]> {
    const rows = await this.repo.listAccounts(USER_ID);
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

  /** Cria um cartão manual (nome, final, limite, fechamento, vencimento). */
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

  // ── Perfil do usuário ──────────────────────────────────────────────────

  async getProfile(): Promise<UserProfile> {
    return this.repo.getProfile(USER_ID);
  }

  async updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const valid = validateProfilePatch(patch);
    return this.repo.updateProfile(USER_ID, valid);
  }

  // ── Resumo, projeção e checklist ───────────────────────────────────────

  /** Cores por categoria: as do banco primeiro; o mapa padrão do mock só
   * como fallback de cor, sem inventar nenhum gasto. */
  private async categoryColors(): Promise<Map<string, string>> {
    const colors = new Map(CATEGORIES.map((c) => [c.name, c.color]));
    for (const cat of await this.repo.listCategories(USER_ID)) {
      colors.set(cat.name, cat.color);
    }
    return colors;
  }

  async getMonthSummary(month: MonthKey): Promise<MonthSummary> {
    const cards = await this.getCards();
    const revenue = await this.repo.getRevenue(USER_ID, month);
    const getTx = (m: MonthKey) => this.getTransactions(m);
    const fixedBills = await this.getFixedBills(month);
    const defs = await this.installmentDefsFor(month);
    // Faturas do ciclo que fecha no mês: o consumo do mês, por cartão.
    const cycleInvoices = await Promise.all(
      cards.map((card) => invoiceDetailFor(getTx, card, month, defs)),
    );
    // "A pagar" do mês: só o que VENCE nele (faturas + fixas fora do cartão).
    const due = await dueTotals(getTx, month, cards, fixedBills, defs);
    const totalCards = due.totalCardsDue;
    const totalFixed = due.totalFixed;
    const totalToPay = due.totalToPay;
    const projectedBalance = round2(revenue - totalToPay);
    const installments = installmentsFor(month, defs);
    const installmentsMonthly = round2(installments.reduce((a, b) => a + b.monthlyAmount, 0));
    const installmentsOpenTotal = round2(
      installments.reduce((a, b) => a + b.remainingAmount + b.monthlyAmount, 0),
    );
    const categories = await categoriesFor(getTx, month, cards, defs, await this.categoryColors());
    const prev = addMonths(month, -1);
    const prevRevenue = await this.repo.getRevenue(USER_ID, prev);
    const prevLabel = monthLabel(prev).split(' ')[0].toLowerCase();
    // Sem receita no mês anterior não há base honesta para o delta.
    const delta =
      prevRevenue > 0 ? ((revenue - prevRevenue) / prevRevenue) * 100 : 0;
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
      totalCards,
      totalFixed,
      totalToPay,
      projectedBalance,
      // Receita 0 não é base para porcentagem.
      balancePct: revenue > 0 ? Math.round((projectedBalance / revenue) * 100) : 0,
      installmentsOpenTotal,
      installmentsMonthly,
      installmentsCount: installments.length,
      categories,
      cards: cycleInvoices.map((inv) => ({
        cardId: inv.card.id,
        invoiceTotal: inv.invoiceTotal,
        limitUsedPct:
          inv.card.limit > 0
            ? Math.min(100, Math.round((inv.invoiceTotal / inv.card.limit) * 100))
            : 0,
        cycleStart: inv.cycleStart,
        cycleEnd: inv.cycleEnd,
        dueDate: inv.dueDate,
        dueMonth: inv.dueMonth,
        dueInSelectedMonth: inv.dueMonth === month,
      })),
      history: await historyFor(
        getTx,
        month,
        cards,
        (m) => this.repo.getRevenue(USER_ID, m),
        (m) => this.getFixedBills(m),
      ),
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
    // é futuro (realizado `null`).
    const past = Math.min(PROJECTION_PAST_MONTHS, count - 1);
    const cards = await this.getCards();
    const getTx = (m: MonthKey) => this.getTransactions(m);
    const out: ProjectionMonth[] = [];
    for (let i = -past; i < count - past; i++) {
      const m = addMonths(fromMonth, i);
      // Comprometido do mês: faturas POR CICLO (o gasto do ciclo que fecha
      // nele) + contas fixas fora do cartão. Sem custo anual fictício: sem
      // dados, o mês projeta 0. O custo recorrente do cartão não soma aqui:
      // ele já está dentro das faturas, via movimentações.
      const defs = await this.installmentDefsFor(m);
      let committed = 0;
      const invs = await Promise.all(cards.map((card) => invoiceDetailFor(getTx, card, m, defs)));
      for (const inv of invs) committed += inv.invoiceTotal;
      const fixed = (await this.getFixedBills(m))
        .filter((b) => b.paymentMethod !== 'cartao')
        .reduce((a, b) => a + b.amount, 0);
      committed = round2(committed + fixed);
      // Receita real do mês (0 quando não há receita registrada — sem jitter).
      const expectedRevenue = await this.repo.getRevenue(USER_ID, m);
      // Realizado só existe para meses passados: o que de fato venceu no
      // mês (faturas + fixas), derivado das transações reais.
      let actual: number | null = null;
      if (i < 0) {
        const due = await dueTotals(getTx, m, cards, await this.getFixedBills(m), defs);
        actual = due.totalToPay;
      }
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
    const [cards, fixed, paidIds, revenue, pluggyItems] = await Promise.all([
      this.getCards(),
      this.getFixedBills(month),
      this.repo.listPaidFixedBills(USER_ID, month),
      this.repo.getRevenue(USER_ID, month),
      this.repo.listPluggyItems(USER_ID),
    ]);
    const isPast = month < currentMonthKey();
    const paidCount = fixed.filter((b) => paidIds.includes(b.id)).length;
    const activePluggy = pluggyItems.filter((p) => p.status === 'ACTIVE');

    const invoices: ClosingChecklistItem =
      cards.length === 0
        ? { id: 'faturas', label: 'Faturas dos cartões conferidas', status: 'done', detail: 'nenhum cartão conectado' }
        : isPast
          ? {
              id: 'faturas',
              label: 'Faturas dos cartões conferidas',
              status: 'done',
              detail: `${cards.length} ${cards.length === 1 ? 'fatura' : 'faturas'} · mês encerrado`,
            }
          : {
              id: 'faturas',
              label: 'Faturas dos cartões conferidas',
              status: 'pending',
              detail: `${cards.length} ${cards.length === 1 ? 'fatura vence' : 'faturas vencem'} no mês`,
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
            label: 'Conta conectada via Pluggy',
            status: 'done',
            detail:
              activePluggy.length === 1 && activePluggy[0].connectorName
                ? activePluggy[0].connectorName
                : `${activePluggy.length} ${activePluggy.length === 1 ? 'conexão ativa' : 'conexões ativas'}`,
          }
        : { id: 'pluggy', label: 'Conta conectada via Pluggy', status: 'pending', detail: 'nenhuma conexão ativa' };

    return [invoices, bills, income, pluggy];
  }
}
