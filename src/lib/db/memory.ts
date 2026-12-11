/**
 * Implementação em memória do repositório — só para desenvolvimento e para o
 * provedor mock. NÃO persiste nada entre restarts.
 *
 * `getRepository()` devolve o `PrismaFinanceRepository` (src/lib/db/prisma.ts)
 * quando `DATABASE_URL` está definida, senão este em memória. O repositório
 * em memória começa VAZIO: nenhum dado fictício é semeado aqui — o provedor
 * mock (`src/lib/data/mock.ts`) tem as próprias constantes e mescla as
 * edições salvas aqui por cima delas.
 */
import type {
  AccountRecord,
  CategoryGoalRecord,
  CategoryRecord,
  FinanceRepository,
  InvestmentPositionRecord,
  LoginUserRecord,
  PhysicalAssetRecord,
  PluggyItemRecord,
  ProfilePatch,
  ProfileRecord,
  RecurrenceRule,
  RevenueRecord,
  TxFlag,
} from '@/lib/db/repository';
import { installmentInMonth } from '@/lib/db/repository';
import { fullName, normalizeEmail, normalizeName } from '@/lib/auth/password';
import type { Card, FixedBill, Installment, InstallmentDef, Transaction } from '@/lib/types';
import { PrismaFinanceRepository } from '@/lib/db/prisma';

export class MemoryRepository implements FinanceRepository {
  private cards = new Map<string, Card>();
  private transactions = new Map<string, Transaction>();
  private txOverrides = new Map<string, Transaction>();
  private installments = new Map<string, Installment>();
  private fixedBills = new Map<string, FixedBill>();
  private pluggyItems = new Map<string, PluggyItemRecord>();
  private accounts = new Map<string, AccountRecord>();
  private revenues: RevenueRecord[] = [];
  private categories = new Map<string, CategoryRecord>();
  private categoryGoals = new Map<string, CategoryGoalRecord>(); // chave: `${userId}|${category}`
  private physicalAssets = new Map<string, PhysicalAssetRecord>();
  private investmentPositions = new Map<string, InvestmentPositionRecord>();
  private paidFixedBills = new Set<string>(); // `${billId}|${month}`
  // ── Modelo de contas fixas e recorrentes (camadas 1–3) ──
  private deletedFixedBillIds = new Set<string>();
  private recurrenceRules = new Map<string, RecurrenceRule>();
  private txFlags = new Map<string, TxFlag>();
  private dismissedSuggestions = new Set<string>();
  private confirmedSuggestions = new Set<string>();

  async listCards(_userId: string): Promise<Card[]> {
    return [...this.cards.values()];
  }
  async upsertCard(_userId: string, card: Card): Promise<Card> {
    this.cards.set(card.id, card);
    return card;
  }

  async listTransactions(_userId: string, month: string): Promise<Transaction[]> {
    return [...this.transactions.values()].filter((t) => t.date.startsWith(month));
  }
  async listTransactionsRange(_userId: string, fromMonth: string, toMonth: string): Promise<Transaction[]> {
    return [...this.transactions.values()].filter((t) => {
      const m = t.date.slice(0, 7);
      return m >= fromMonth && m <= toMonth;
    });
  }
  async listTransactionsForAccountLabels(_userId: string, labels: string[]): Promise<Transaction[]> {
    const set = new Set(labels);
    return [...this.transactions.values()].filter((t) => t.accountLabel && set.has(t.accountLabel));
  }
  async getTransactionById(_userId: string, id: string): Promise<Transaction | null> {
    return this.transactions.get(id) ?? null;
  }
  async upsertTransactions(_userId: string, txs: Transaction[]): Promise<number> {
    for (const t of txs) this.transactions.set(t.id, t);
    return txs.length;
  }
  async listTxOverrides(_userId: string): Promise<Transaction[]> {
    return [...this.txOverrides.values()];
  }
  async saveTxOverride(_userId: string, tx: Transaction): Promise<Transaction> {
    this.txOverrides.set(tx.id, { ...tx });
    return tx;
  }
  async saveTxOverrides(_userId: string, txs: Transaction[]): Promise<void> {
    for (const tx of txs) this.txOverrides.set(tx.id, { ...tx });
  }
  async deleteTransaction(_userId: string, id: string): Promise<boolean> {
    // Usuário único em memória (mesmo padrão dos demais métodos daqui);
    // o escopo de dono é conferido no provedor/rota.
    const had =
      this.transactions.delete(id) || this.txOverrides.delete(id) || this.txFlags.delete(id);
    // Garante a limpeza completa mesmo se o primeiro delete já deu true.
    this.transactions.delete(id);
    this.txOverrides.delete(id);
    this.txFlags.delete(id);
    return had;
  }

  async listInstallments(_userId: string, month: string): Promise<Installment[]> {
    const out: Installment[] = [];
    for (const inst of this.installments.values()) {
      const view = installmentInMonth(inst, month);
      if (view) out.push(view);
    }
    return out;
  }
  async listInstallmentDefs(_userId: string, fromMonth: string, toMonth: string): Promise<InstallmentDef[]> {
    return [...this.installments.values()]
      .filter((i) => i.startMonth <= toMonth && i.endMonth >= fromMonth)
      .map(({ current: _c, remainingAmount: _r, ...def }) => def);
  }
  async upsertInstallment(_userId: string, inst: Installment): Promise<Installment> {
    this.installments.set(inst.id, inst);
    return inst;
  }

  async listFixedBills(_userId: string, month: string): Promise<FixedBill[]> {
    return [...this.fixedBills.values()].map((b) => ({
      ...b,
      paid: this.paidFixedBills.has(`${b.id}|${month}`),
    }));
  }
  async upsertFixedBill(_userId: string, bill: FixedBill): Promise<FixedBill> {
    this.fixedBills.set(bill.id, bill);
    return bill;
  }
  async deleteFixedBill(_userId: string, id: string): Promise<void> {
    this.fixedBills.delete(id);
  }
  async listDeletedFixedBillIds(_userId: string): Promise<string[]> {
    return [...this.deletedFixedBillIds];
  }
  async markFixedBillDeleted(_userId: string, id: string): Promise<void> {
    this.deletedFixedBillIds.add(id);
    this.fixedBills.delete(id);
  }
  async listFixedBillOverrides(_userId: string): Promise<FixedBill[]> {
    return [...this.fixedBills.values()];
  }

  // ── Recorrência: regras aprendidas, flags e sugestões resolvidas ──
  async listRecurrenceRules(_userId: string): Promise<RecurrenceRule[]> {
    return [...this.recurrenceRules.values()];
  }
  async getRecurrenceRule(
    _userId: string,
    descriptionKey: string,
  ): Promise<RecurrenceRule | null> {
    return this.recurrenceRules.get(descriptionKey) ?? null;
  }
  async saveRecurrenceRule(_userId: string, rule: RecurrenceRule): Promise<RecurrenceRule> {
    const prev = this.recurrenceRules.get(rule.descriptionKey);
    const merged: RecurrenceRule = {
      ...rule,
      category: rule.category ?? prev?.category,
    };
    this.recurrenceRules.set(rule.descriptionKey, merged);
    return merged;
  }
  async listTxFlags(_userId: string): Promise<TxFlag[]> {
    return [...this.txFlags.values()];
  }
  async saveTxFlag(_userId: string, flag: TxFlag): Promise<TxFlag> {
    const prev = this.txFlags.get(flag.txId) ?? { txId: flag.txId };
    const merged: TxFlag = { ...prev, ...flag, txId: flag.txId };
    this.txFlags.set(flag.txId, merged);
    return merged;
  }
  async listDismissedSuggestions(_userId: string): Promise<string[]> {
    return [...this.dismissedSuggestions];
  }
  async dismissSuggestion(_userId: string, id: string): Promise<void> {
    this.dismissedSuggestions.add(id);
  }
  async listConfirmedSuggestions(_userId: string): Promise<string[]> {
    return [...this.confirmedSuggestions];
  }
  async confirmSuggestion(_userId: string, id: string): Promise<void> {
    this.confirmedSuggestions.add(id);
  }
  async listSuggestionResolutions(
    _userId: string,
  ): Promise<{ dismissed: string[]; confirmed: string[] }> {
    return {
      dismissed: [...this.dismissedSuggestions],
      confirmed: [...this.confirmedSuggestions],
    };
  }

  async listPluggyItems(userId: string): Promise<PluggyItemRecord[]> {
    return [...this.pluggyItems.values()].filter((i) => i.userId === userId);
  }
  async savePluggyItem(item: Omit<PluggyItemRecord, 'createdAt' | 'updatedAt'>): Promise<PluggyItemRecord> {
    const now = new Date();
    // Atualização (ex.: sync atualizando lastSyncAt) não pode resetar a data
    // da conexão: preserva o createdAt original quando o registro já existe.
    const prev = this.pluggyItems.get(item.id);
    const rec: PluggyItemRecord = { ...item, createdAt: prev?.createdAt ?? now, updatedAt: now };
    this.pluggyItems.set(item.id, rec);
    return rec;
  }
  async deletePluggyItem(id: string): Promise<void> {
    this.pluggyItems.delete(id);
  }

  // ── Contas, receita, categorias e pagamentos de fixas ──
  async listAccounts(userId: string): Promise<AccountRecord[]> {
    return [...this.accounts.values()].filter((a) => a.userId === userId);
  }
  async upsertAccount(
    userId: string,
    account: Omit<AccountRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<AccountRecord> {
    // pluggyId é a chave de idempotência: a mesma conta nunca cria duas linhas.
    const existing = account.pluggyId
      ? [...this.accounts.values()].find((a) => a.pluggyId === account.pluggyId)
      : undefined;
    const now = new Date();
    if (existing) {
      const next: AccountRecord = { ...existing, ...account, id: existing.id, updatedAt: now };
      this.accounts.set(existing.id, next);
      return next;
    }
    const rec: AccountRecord = {
      ...account,
      id: `acc-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      userId,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(rec.id, rec);
    return rec;
  }

  async getRevenue(userId: string, month: string): Promise<number> {
    return this.revenues
      .filter((r) => r.userId === userId && r.month === month)
      .reduce((a, r) => a + r.amount, 0);
  }
  async listRevenues(userId: string, fromMonth: string, toMonth: string): Promise<{ month: string; amount: number }[]> {
    const byMonth = new Map<string, number>();
    for (const r of this.revenues) {
      if (r.userId !== userId || r.month < fromMonth || r.month > toMonth) continue;
      byMonth.set(r.month, (byMonth.get(r.month) ?? 0) + r.amount);
    }
    return [...byMonth.entries()].map(([month, amount]) => ({ month, amount }));
  }
  async upsertRevenue(
    userId: string,
    month: string,
    amount: number,
    source?: string,
  ): Promise<RevenueRecord> {
    const existing = this.revenues.find(
      (r) => r.userId === userId && r.month === month && (r.source ?? null) === (source ?? null),
    );
    if (existing) {
      existing.amount = amount;
      return existing;
    }
    const rec: RevenueRecord = {
      id: `rev-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      userId,
      month,
      amount,
      source,
    };
    this.revenues.push(rec);
    return rec;
  }

  async listCategories(userId: string): Promise<CategoryRecord[]> {
    return [...this.categories.values()].filter((c) => c.userId === userId);
  }
  async upsertCategory(userId: string, name: string, color: string): Promise<CategoryRecord> {
    const key = `${userId}|${name}`;
    const existing = this.categories.get(key);
    if (existing) {
      existing.color = color;
      return existing;
    }
    const rec: CategoryRecord = {
      id: `cat-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      userId,
      name,
      color,
    };
    this.categories.set(key, rec);
    return rec;
  }

  async listPaidFixedBills(userId: string, month: string): Promise<string[]> {
    void userId;
    const prefix = `|${month}`;
    return [...this.paidFixedBills]
      .filter((k) => k.endsWith(prefix))
      .map((k) => k.slice(0, -prefix.length));
  }
  async markFixedBillPaid(_userId: string, billId: string, month: string): Promise<void> {
    this.paidFixedBills.add(`${billId}|${month}`);
  }

  // ── Metas por categoria e patrimônio físico ──
  async listCategoryGoals(userId: string): Promise<CategoryGoalRecord[]> {
    return [...this.categoryGoals.values()]
      .filter((g) => g.userId === userId)
      .sort((a, b) => a.category.localeCompare(b.category, 'pt-BR'));
  }
  async upsertCategoryGoal(
    userId: string,
    goal: { category: string; targetAmount: number },
  ): Promise<CategoryGoalRecord> {
    const key = `${userId}|${goal.category}`;
    const existing = this.categoryGoals.get(key);
    if (existing) {
      existing.targetAmount = goal.targetAmount;
      return existing;
    }
    const rec: CategoryGoalRecord = {
      id: `goal-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      userId,
      category: goal.category,
      targetAmount: goal.targetAmount,
    };
    this.categoryGoals.set(key, rec);
    return rec;
  }
  async listPhysicalAssets(userId: string): Promise<PhysicalAssetRecord[]> {
    return [...this.physicalAssets.values()]
      .filter((a) => a.userId === userId)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  async createPhysicalAsset(
    userId: string,
    asset: { name: string; type: string; value: number },
  ): Promise<PhysicalAssetRecord> {
    const rec: PhysicalAssetRecord = {
      id: `asset-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      userId,
      name: asset.name,
      type: asset.type,
      value: asset.value,
    };
    this.physicalAssets.set(rec.id, rec);
    return rec;
  }
  async deletePhysicalAsset(userId: string, id: string): Promise<void> {
    const rec = this.physicalAssets.get(id);
    if (rec?.userId === userId) this.physicalAssets.delete(id);
  }

  // Posições de investimento (tarefa 11): mesmo contrato do Prisma —
  // leitura só das contáveis; escrita espelha o item inteiro.
  async listActiveInvestmentPositions(
    userId: string,
  ): Promise<InvestmentPositionRecord[]> {
    return [...this.investmentPositions.values()]
      .filter(
        (p) =>
          p.userId === userId &&
          p.status === 'ACTIVE' &&
          p.balance > 0 &&
          (p.currencyCode || 'BRL') === 'BRL',
      )
      .sort((a, b) => b.balance - a.balance);
  }
  async replaceInvestmentPositions(
    userId: string,
    itemId: string,
    positions: InvestmentPositionRecord[],
  ): Promise<number | null> {
    const keep = new Set(positions.map((p) => p.id));
    for (const [id, rec] of this.investmentPositions) {
      if (rec.userId === userId && rec.itemId === itemId && !keep.has(id)) {
        this.investmentPositions.delete(id);
      }
    }
    for (const p of positions) {
      this.investmentPositions.set(p.id, { ...p, userId, itemId });
    }
    return positions.length;
  }

  // ── Perfil do usuário ──
  private profiles = new Map<string, ProfileRecord>();
  /** Hash bcryptjs da senha, por usuário (nunca sai do servidor). */
  private passwordHashes = new Map<string, string>();

  async getProfile(userId: string): Promise<ProfileRecord> {
    return (
      this.profiles.get(userId) ?? {
        firstName: null,
        lastName: null,
        email: null,
        photoUrl: null,
        hasPassword: this.passwordHashes.has(userId),
      }
    );
  }

  async updateProfile(userId: string, patch: ProfilePatch): Promise<ProfileRecord> {
    const current = await this.getProfile(userId);
    const next: ProfileRecord = {
      firstName: patch.firstName !== undefined ? patch.firstName : current.firstName,
      lastName: patch.lastName !== undefined ? patch.lastName : current.lastName,
      email: patch.email !== undefined ? patch.email : current.email,
      photoUrl: patch.photoUrl !== undefined ? patch.photoUrl : current.photoUrl,
      hasPassword: this.passwordHashes.has(userId),
    };
    this.profiles.set(userId, next);
    return next;
  }

  // ── Login por usuário ──

  private toLoginUser(userId: string): LoginUserRecord | null {
    const p = this.profiles.get(userId);
    if (!p) return null;
    return {
      id: userId,
      firstName: p.firstName,
      lastName: p.lastName,
      email: p.email ?? '',
      passwordHash: this.passwordHashes.get(userId) ?? null,
    };
  }

  async findLoginUser(identifier: string): Promise<LoginUserRecord | null> {
    const needle = normalizeName(identifier).toLowerCase();
    if (!needle) return null;
    for (const userId of this.profiles.keys()) {
      const u = this.toLoginUser(userId);
      if (!u || !u.passwordHash) continue;
      const email = normalizeEmail(u.email);
      const name = fullName(u.firstName ?? '', u.lastName ?? '').toLowerCase();
      if (needle === email || (name && needle === name)) return u;
    }
    return null;
  }

  async getLoginUserById(id: string): Promise<LoginUserRecord | null> {
    return this.toLoginUser(id);
  }

  async hasAnyPassword(): Promise<boolean> {
    return this.passwordHashes.size > 0;
  }

  async setPasswordIfUnset(userId: string, passwordHash: string): Promise<boolean> {
    if (this.passwordHashes.has(userId)) return false;
    this.passwordHashes.set(userId, passwordHash);
    const current = this.profiles.get(userId);
    if (current) this.profiles.set(userId, { ...current, hasPassword: true });
    return true;
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<boolean> {
    if (!this.profiles.has(userId)) return false;
    this.passwordHashes.set(userId, passwordHash);
    const current = this.profiles.get(userId);
    if (current) this.profiles.set(userId, { ...current, hasPassword: true });
    return true;
  }
}

// Singleton em memória (só dev, sem DATABASE_URL) ou Prisma (com banco).
let memoryRepo: MemoryRepository | null = null;
let prismaRepo: PrismaFinanceRepository | null = null;
export function getRepository(): FinanceRepository {
  if (process.env.DATABASE_URL) {
    if (!prismaRepo) prismaRepo = new PrismaFinanceRepository();
    return prismaRepo;
  }
  if (!memoryRepo) memoryRepo = new MemoryRepository();
  return memoryRepo;
}
