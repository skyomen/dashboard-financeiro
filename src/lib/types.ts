/**
 * Tipos centrais do app. Tudo aqui é o "contrato" que os provedores de dados
 * (mock, Pluggy, banco de dados) precisam cumprir — a UI só conhece estes
 * tipos, nunca o formato cru da Pluggy ou do banco.
 */

export type MonthKey = string; // 'YYYY-MM', ex.: '2026-12'

export interface Card {
  id: string;
  name: string;
  variant: string;
  last4: string;
  /** Gradiente do cartão (chave em globals.css: .cc-nubank, .cc-btg...). */
  gradient: 'nubank' | 'btg' | 'xp' | 'itau' | 'default';
  limit: number;
  closeDay: number;
  dueDay: number;
  /** Custo recorrente mensal que cai sempre neste cartão (assinaturas etc.). */
  recurringCost: number;
}

export interface CardInvoice {
  cardId: string;
  /** Total da fatura do mês selecionado. */
  invoiceTotal: number;
  /** % do limite comprometido pela fatura. */
  limitUsedPct: number;
}

export interface CategorySpend {
  categoryId: string;
  name: string;
  color: string;
  amount: number;
}

export type TransactionType = 'DEBIT' | 'CREDIT';
export type TransactionStatus = 'POSTED' | 'PENDING';

export interface Transaction {
  id: string;
  cardId?: string;
  description: string;
  category: string;
  amount: number;
  /** ISO 8601. */
  date: string;
  type: TransactionType;
  status: TransactionStatus;
  installmentNumber?: number;
  totalInstallments?: number;
  /** 'YYYY-MM' da fatura prevista (Pluggy: billForecastDate). */
  billForecast?: MonthKey;
  paymentType?: 'SINGLE' | 'INSTALLMENT';
}

export interface Installment {
  id: string;
  name: string;
  cardId: string;
  cardName: string;
  /** Parcela atual dentro do mês selecionado (1-based). */
  current: number;
  total: number;
  monthlyAmount: number;
  remainingAmount: number;
  /** 'YYYY-MM' da primeira e da última parcela. */
  startMonth: MonthKey;
  endMonth: MonthKey;
}

export interface FixedBill {
  id: string;
  name: string;
  detail: string;
  day: number;
  amount: number;
  paid?: boolean;
}

export interface HistoryPoint {
  month: MonthKey;
  label: string;
  revenue: number;
  expense: number;
}

export interface MonthSummary {
  month: MonthKey;
  label: string;
  revenue: number;
  revenueDelta: string;
  revenueDeltaUp: boolean;
  totalCards: number;
  totalFixed: number;
  totalToPay: number;
  projectedBalance: number;
  /** Sobra em % da receita. */
  balancePct: number;
  installmentsOpenTotal: number;
  installmentsMonthly: number;
  installmentsCount: number;
  categories: CategorySpend[];
  cards: CardInvoice[];
  history: HistoryPoint[];
}

export interface ProjectionMonth {
  month: MonthKey;
  label: string;
  /** Tudo já comprometido: parcelas + recorrentes + contas fixas + anuais. */
  committed: number;
  expectedRevenue: number;
  /** true quando committed > expectedRevenue (o mês já começa negativo). */
  startsNegative: boolean;
}

export type ChecklistStatus = 'done' | 'partial' | 'pending';

export interface ClosingChecklistItem {
  id: string;
  label: string;
  status: ChecklistStatus;
  detail: string;
}

export interface DashboardData {
  summary: MonthSummary;
  cards: Card[];
  installments: Installment[];
  fixedBills: FixedBill[];
  projection: ProjectionMonth[];
  checklist: ClosingChecklistItem[];
}
