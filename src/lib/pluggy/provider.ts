import { DbFinanceProvider } from '@/lib/data/db';
import { syncAllItems, syncItem } from '@/lib/pluggy/sync';
import type { SyncAllResult, SyncItemResult } from '@/lib/pluggy/sync';
import type { BootstrapData, CategorizeResult, FinanceProvider } from '@/lib/data/provider';
import type {
  AccountSummary,
  Card,
  CategoryGoal,
  ClosingChecklistItem,
  FixedBill,
  Installment,
  MonthKey,
  MonthSummary,
  DashboardData,
  PaymentMethod,
  PhysicalAsset,
  ProjectionMonth,
  RecurrenceSuggestion,
  Transaction,
  UserProfile,
} from '@/lib/types';

/**
 * Provedor Pluggy — DELEGAÇÃO, não leitura da Pluggy.
 *
 * A Pluggy é FONTE de sincronização, não provedor de leitura: o widget
 * Connect cria o Item, `src/lib/pluggy/sync.ts` puxa contas/transações/
 * faturas/parcelas e persiste no repositório, o webhook re-sincroniza
 * quando há dados novos — e QUEM LÊ os dados para o dashboard é o
 * `DbFinanceProvider` (banco), abaixo. Ler a API da Pluggy a cada acesso
 * seria lento, frágil (apiKey de 2h, rate limit) e devolveria números
 * diferentes a cada chamada; o banco é a fonte única de leitura.
 *
 * Por isso todos os métodos de `FinanceProvider` delegam 1:1 ao
 * `DbFinanceProvider`. Os dois métodos extras expõem o sync:
 * `syncItem(itemId)` / `syncAll()` (usados pelo webhook e pela rota
 * POST /api/pluggy/sync).
 *
 * App de usuário único: userId fixo `'default'` até existir login
 * multiusuário.
 */
export class PluggyFinanceProvider implements FinanceProvider {
  private readonly delegate = new DbFinanceProvider();

  /** Sincroniza um item (contas, transações, parcelas, receita). */
  syncItem(itemId: string): Promise<SyncItemResult> {
    return syncItem(itemId, 'default');
  }

  /** Sincroniza todos os itens salvos (best-effort por item). */
  syncAll(): Promise<SyncAllResult> {
    return syncAllItems('default');
  }

  getBootstrap(month: MonthKey): Promise<BootstrapData> {
    return this.delegate.getBootstrap(month);
  }
  getDashboard(
    month: MonthKey,
    projectionMonths: number,
  ): Promise<DashboardData & { isEmpty: boolean }> {
    return this.delegate.getDashboard(month, projectionMonths);
  }
  getMonthSummary(month: MonthKey): Promise<MonthSummary> {
    return this.delegate.getMonthSummary(month);
  }
  getCards(): Promise<Card[]> {
    return this.delegate.getCards();
  }
  updateCard(id: string, patch: Partial<{ closeDay: number; dueDay: number }>): Promise<Card> {
    return this.delegate.updateCard(id, patch);
  }
  getInstallments(month: MonthKey): Promise<Installment[]> {
    return this.delegate.getInstallments(month);
  }
  getFixedBills(month: MonthKey): Promise<FixedBill[]> {
    return this.delegate.getFixedBills(month);
  }
  getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]> {
    return this.delegate.getProjection(fromMonth, months);
  }
  getClosingChecklist(month: MonthKey): Promise<ClosingChecklistItem[]> {
    return this.delegate.getClosingChecklist(month);
  }
  listBills(month: MonthKey): Promise<{ fixed: FixedBill[]; recurringOnly: FixedBill[] }> {
    return this.delegate.listBills(month);
  }
  createFixedBill(input: {
    name: string;
    amount: number;
    day: number;
    paymentMethod: PaymentMethod;
    cardId?: string;
    isRecurring?: boolean;
    detail?: string;
  }): Promise<FixedBill> {
    return this.delegate.createFixedBill(input);
  }
  updateFixedBill(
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
    return this.delegate.updateFixedBill(id, patch);
  }
  deleteFixedBill(id: string): Promise<void> {
    return this.delegate.deleteFixedBill(id);
  }
  getTransactions(month: MonthKey): Promise<Transaction[]> {
    return this.delegate.getTransactions(month);
  }
  getRecurrenceSuggestions(month: MonthKey): Promise<RecurrenceSuggestion[]> {
    return this.delegate.getRecurrenceSuggestions(month);
  }
  deleteTransaction(id: string, ownerId?: string): Promise<void> {
    return this.delegate.deleteTransaction(id, ownerId);
  }
  categorizeTransaction(id: string, category: string): Promise<CategorizeResult> {
    return this.delegate.categorizeTransaction(id, category);
  }
  flagTransaction(
    id: string,
    flags: { isRecurring?: boolean; isFixed?: boolean },
  ): Promise<Transaction> {
    return this.delegate.flagTransaction(id, flags);
  }
  updateTransaction(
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
    return this.delegate.updateTransaction(id, patch);
  }
  resolveSuggestion(
    id: string,
    action: 'confirm' | 'dismiss',
    kind?: 'fixed' | 'recurring',
  ): Promise<{ suggestion: RecurrenceSuggestion; bill: FixedBill | null }> {
    return this.delegate.resolveSuggestion(id, action, kind);
  }

  // ── Versão 2 (Fase 0): delegação 1:1 ao DbFinanceProvider. ──

  createTransaction(input: {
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
    return this.delegate.createTransaction(input);
  }
  getAccounts(): Promise<AccountSummary[]> {
    return this.delegate.getAccounts();
  }
  createAccount(input: {
    name: string;
    kind: 'corrente' | 'poupanca' | 'carteira';
    initialBalance?: number;
    dueDay: number;
  }): Promise<AccountSummary> {
    return this.delegate.createAccount(input);
  }
  getCategoryGoals(): Promise<CategoryGoal[]> {
    return this.delegate.getCategoryGoals();
  }
  setCategoryGoal(category: string, targetAmount: number): Promise<CategoryGoal> {
    return this.delegate.setCategoryGoal(category, targetAmount);
  }
  updateCategoryGoal(id: string, targetAmount: number): Promise<CategoryGoal> {
    return this.delegate.updateCategoryGoal(id, targetAmount);
  }
  listPhysicalAssets(): Promise<PhysicalAsset[]> {
    return this.delegate.listPhysicalAssets();
  }
  createPhysicalAsset(input: {
    name: string;
    type: PhysicalAsset['type'];
    value: number;
  }): Promise<PhysicalAsset> {
    return this.delegate.createPhysicalAsset(input);
  }
  deletePhysicalAsset(id: string): Promise<void> {
    return this.delegate.deletePhysicalAsset(id);
  }
  createCard(input: {
    name: string;
    last4: string;
    limit: number;
    closeDay: number;
    dueDay: number;
    gradient: Card['gradient'];
    variant?: string;
  }): Promise<Card> {
    return this.delegate.createCard(input);
  }
  getProfile(): Promise<UserProfile> {
    return this.delegate.getProfile();
  }
  updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    return this.delegate.updateProfile(patch);
  }
}
