import type {
  Card,
  ClosingChecklistItem,
  FixedBill,
  Installment,
  MonthKey,
  MonthSummary,
  ProjectionMonth,
} from '@/lib/types';

/**
 * Contrato de dados do dashboard. A UI e as rotas de API só conhecem esta
 * interface — trocar a fonte de dados (mock → Pluggy → banco) não muda nada
 * na tela.
 */
export interface FinanceProvider {
  getMonthSummary(month: MonthKey): Promise<MonthSummary>;
  getCards(): Promise<Card[]>;
  getInstallments(month: MonthKey): Promise<Installment[]>;
  getFixedBills(month: MonthKey): Promise<FixedBill[]>;
  /**
   * Projeção de valores já comprometidos. `months` pode ir até 120 (10 anos)
   * — o modelo de dados suporta, a UI mostra 12 por padrão.
   */
  getProjection(fromMonth: MonthKey, months: number): Promise<ProjectionMonth[]>;
  getClosingChecklist(month: MonthKey): Promise<ClosingChecklistItem[]>;
}
