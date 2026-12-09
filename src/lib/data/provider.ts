import type {
  Card,
  ClosingChecklistItem,
  FixedBill,
  Installment,
  MonthKey,
  MonthSummary,
  PaymentMethod,
  ProjectionMonth,
  RecurrenceSuggestion,
  Transaction,
} from '@/lib/types';

/**
 * Contrato de dados do dashboard. A UI e as rotas de API só conhecem esta
 * interface — trocar a fonte de dados (mock → Pluggy → banco) não muda nada
 * na tela.
 */
export interface FinanceProvider {
  getMonthSummary(month: MonthKey): Promise<MonthSummary>;
  getCards(): Promise<Card[]>;
  /** Edita o ciclo do cartão: dia de fechamento e/ou de vencimento. */
  updateCard(id: string, patch: Partial<{ closeDay: number; dueDay: number }>): Promise<Card>;
  getInstallments(month: MonthKey): Promise<Installment[]>;
  getFixedBills(month: MonthKey): Promise<FixedBill[]>;
  /**
   * Projeção de valores já comprometidos. `months` pode ir até 120 (10 anos).
   * A janela cobre `months` meses com mês zero em `fromMonth`: os 6 primeiros
   * meses são histórico (com valor realizado) e o restante é futuro
   * (realizado `null`). A UI mostra 60 meses por padrão.
   */
  getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]>;
  getClosingChecklist(month: MonthKey): Promise<ClosingChecklistItem[]>;
  // ── Contas fixas e recorrentes ──
  /** Contas fixas + recorrentes sem valor fixo, para a página de Contas. */
  listBills(month: MonthKey): Promise<{ fixed: FixedBill[]; recurringOnly: FixedBill[] }>;
  createFixedBill(input: {
    name: string;
    amount: number;
    day: number;
    paymentMethod: PaymentMethod;
    cardId?: string;
    isRecurring?: boolean;
    detail?: string;
  }): Promise<FixedBill>;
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
  ): Promise<FixedBill>;
  deleteFixedBill(id: string): Promise<void>;
  // ── Movimentações e detecção de recorrência ──
  getTransactions(month: MonthKey): Promise<Transaction[]>;
  getRecurrenceSuggestions(month: MonthKey): Promise<RecurrenceSuggestion[]>;
  /** Marca/desmarca recorrente e/ou fixa numa movimentação e aprende a
   * regra para as próximas com a mesma descrição. */
  flagTransaction(id: string, flags: { isRecurring?: boolean; isFixed?: boolean }): Promise<Transaction>;
  /** Edita um lançamento (descrição, valor, data, categoria, cartão/conta,
   * tipo e marcadores). A edição é salva como override e passa a valer em
   * todo o app — inclusive nas faturas do ciclo, que derivam das
   * movimentações. Se a data mudar de mês, o lançamento move de mês. */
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
  ): Promise<Transaction>;
  /** Confirma (como fixa ou só recorrente) ou dispensa uma sugestão. */
  resolveSuggestion(
    id: string,
    action: 'confirm' | 'dismiss',
    kind?: 'fixed' | 'recurring',
  ): Promise<{ suggestion: RecurrenceSuggestion; bill: FixedBill | null }>;
}
