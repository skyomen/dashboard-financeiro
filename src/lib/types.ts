/**
 * Tipos centrais do app. Tudo aqui é o "contrato" que os provedores de dados
 * (mock, Pluggy, banco de dados) precisam cumprir — a UI só conhece estes
 * tipos, nunca o formato cru da Pluggy ou do banco.
 */

export type MonthKey = string; // 'YYYY-MM', ex.: '2026-12'

/** Forma de pagamento de uma conta ou movimentação. */
export type PaymentMethod = 'cartao' | 'pix' | 'boleto' | 'debito';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cartao: 'Cartão',
  pix: 'Pix',
  boleto: 'Boleto',
  debito: 'Débito',
};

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
  /** Total da fatura do mês selecionado: soma dos gastos do ciclo que fecha
   * nele (movimentações por data + parcelas que caem no ciclo). */
  invoiceTotal: number;
  /** % do limite comprometido pela fatura. */
  limitUsedPct: number;
  /** Ciclo da fatura ('YYYY-MM-DD'): do dia seguinte ao fechamento anterior
   * até o dia de fechamento deste mês. */
  cycleStart: string;
  cycleEnd: string;
  /** Data de vencimento desta fatura (pode cair no mês seguinte quando
   * dueDay <= closeDay). */
  dueDate: string;
  /** 'YYYY-MM' do vencimento. */
  dueMonth: MonthKey;
  /** true quando o vencimento cai no mês selecionado. */
  dueInSelectedMonth: boolean;
}

export interface CategorySpend {
  categoryId: string;
  name: string;
  color: string;
  amount: number;
}

export type TransactionType = 'DEBIT' | 'CREDIT';
export type TransactionStatus = 'POSTED' | 'PENDING';

/** Conta bancária / de investimento com saldo persistido (lida do banco,
 * nunca da API da Pluggy ao vivo). */
export interface AccountSummary {
  id: string;
  name: string;
  /** BANK | CREDIT_CARD | INVESTMENT ... */
  type: string;
  subtype?: string;
  balance: number;
  currencyCode: string;
  itemId?: string;
  /** Id da conta na Pluggy (chave que liga a conta ao cartão gerado pelo
   * sync: o cartão de crédito tem id = pluggyId da conta de origem). */
  pluggyId?: string;
  /** true = conta manual (cadastrada pelo usuário, sem Pluggy). O saldo
   * exibido é DERIVADO: saldo inicial + créditos até hoje − débitos com
   * vencimento até hoje (ver src/lib/data/engine.ts). Conta conectada
   * mantém o saldo armazenado pelo sync. */
  manual?: boolean;
  /** Tipo da conta manual: corrente, poupança ou carteira. */
  accountKind?: 'corrente' | 'poupanca' | 'carteira';
  /** Conta manual: 0 = pagamento na hora (Pix/débito vencem na data do
   * lançamento); 1–31 = débitos vencem nesse dia do MÊS SEGUINTE ao
   * lançamento (modelo do usuário: gasto do mês pago no mês seguinte). */
  dueDay?: number;
  /** Saldo inicial da conta manual (o `balance` já vem derivado). */
  initialBalance?: number;
}

/** Definição de parcelamento (sem a visão de um mês específico). */
export type InstallmentDef = Omit<Installment, 'current' | 'remainingAmount'>;

/** Sugestão de descrição/categoria para o Adicionar (payload limitado). */
export interface DescriptionHint {
  description: string;
  category: string;
  channel?: PaymentMethod;
  cardId?: string;
  accountLabel?: string;
}

/** Meta de gasto mensal por categoria (tabela category_goals). */
export interface CategoryGoal {
  id: string;
  category: string;
  targetAmount: number;
}

/**
 * Perfil do usuário (tabela users): os mesmos campos da tela de Dados
 * pessoais — nome, sobrenome, e-mail e foto (data URI comprimida no
 * cliente). Sem perfil, os campos são null: estado vazio honesto, nunca
 * valor inventado. `hasPassword` diz se o usuário já definiu a senha de
 * acesso (sem ela, o onboarding / primeiro acesso pede a senha).
 */
export interface UserProfile {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  photoUrl: string | null;
  hasPassword: boolean;
}

/** Bem físico (tabela physical_assets): imóvel, veículo ou outro. */
export interface PhysicalAsset {
  id: string;
  name: string;
  type: 'IMOVEL' | 'VEICULO' | 'OUTRO';
  value: number;
}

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
  /** Canal da movimentação (cartão, Pix, boleto ou débito). */
  channel?: PaymentMethod;
  /** Rótulo da origem quando não é cartão (ex.: 'Conta corrente'). */
  accountLabel?: string;
  /** true quando a cobrança se repete (assinatura, plano, mensalidade). */
  isRecurring?: boolean;
  /** true quando é uma obrigação com valor e vencimento (aluguel, TIM). */
  isFixed?: boolean;
  /** Como a classificação chegou aqui: detectada por padrão, marcada pelo
   * usuário, ou herdada de uma regra aprendida com uma marcação anterior. */
  recurrenceSource?: 'auto' | 'manual' | 'learned';
  /** Origem do lançamento: true = criado manualmente no app (pode ser
   * excluído); false = importado da conexão com o banco (Open Finance),
   * que NÃO pode ser excluído aqui. Campo enxuto e honesto — o id da
   * Pluggy nunca vai para a tela. Ausente = origem desconhecida, tratado
   * como importado (não excluível) por segurança. */
  manual?: boolean;
}

/** Prefixo dos ids de lançamento criado manualmente no app
 * (createTransaction dos provedores). É a marca de origem dos registros
 * antigos: o sync gravava o id da Pluggy como `id` sem preencher a
 * coluna pluggyId, então pluggyId nulo sozinho NÃO prova que é manual —
 * importado antigo também tem pluggyId nulo. Manual de verdade é
 * pluggyId vazio E id com este prefixo (ids da Pluggy são UUIDs). */
export const MANUAL_TX_ID_PREFIX = 'tx-manual-';
export function isManualTransactionId(id: string): boolean {
  return id.startsWith(MANUAL_TX_ID_PREFIX);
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
  /** Dia do mês em que a parcela é cobrada no cartão — define em qual
   * ciclo (fatura) o valor mensal cai. */
  chargeDay: number;
}

export interface FixedBill {
  id: string;
  name: string;
  detail: string;
  day: number;
  amount: number;
  paid?: boolean;
  /** Forma de pagamento: cartão, Pix, boleto ou débito automático. */
  paymentMethod: PaymentMethod;
  /** Cartão usado quando paymentMethod é 'cartao'. */
  cardId?: string;
  /** true quando é uma obrigação com valor e vencimento (aluguel, TIM). */
  isFixed: boolean;
  /** true quando a cobrança se repete todo mês (assinatura, plano). */
  isRecurring: boolean;
  /** De onde veio o registro: do modelo, criado pelo usuário, ou gerado ao
   * confirmar uma sugestão de recorrência. */
  source?: 'mock' | 'manual' | 'suggestion';
}

/**
 * Sugestão de recorrência gerada pela detecção de padrão: uma cobrança com
 * a mesma descrição (e valor parecido) que aparece todo mês. O usuário
 * confirma (como fixa e recorrente, ou só como recorrente) ou dispensa.
 */
export interface RecurrenceSuggestion {
  /** Id estável: `sug:<descrição normalizada>|<canal>|<cartão>`. */
  id: string;
  description: string;
  category: string;
  channel: PaymentMethod;
  cardId?: string;
  /** Valor típico (mediana dos últimos meses). */
  amount: number;
  /** Em quantos meses distintos a cobrança apareceu. */
  occurrences: number;
  /** Meses em que apareceu ('YYYY-MM'). */
  months: MonthKey[];
  /** 0..1 — cresce com nº de ocorrências e estabilidade do valor. */
  confidence: number;
  /** true quando o valor é praticamente igual todo mês (cara de conta fixa). */
  amountStable: boolean;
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
  /** Soma das faturas que VENCEM no mês selecionado (não as do ciclo que
   * fecha nele — ex.: a fatura de dezembro do Nubank vence em janeiro). */
  totalCards: number;
  /** Contas fixas com vencimento no mês, fora do cartão (as pagas no cartão
   * já estão dentro da fatura e não somam aqui, para não contar duas vezes). */
  totalFixed: number;
  /** Débitos de conta (manual/conectada) e órfãos legados (sem cartão nem
   * conta) com vencimento no mês. Conta manual com dia fixo vence no mês
   * seguinte ao lançamento; na hora/conectada/órfão vencem na data do
   * lançamento. Sem isso, um lançamento sem cartão sumia do total. */
  totalAccount: number;
  /** totalCards + totalFixed + totalAccount — a ÚNICA definição de
   * "a pagar no mês", reusada pela projeção (committed) e por
   * "Comprometido 6 meses" de Parcelas. */
  totalToPay: number;
  /** Gasto do mês na mesma base das categorias (ciclo dos cartões +
   * débitos de conta/órfão do mês + fixas fora do cartão + parcelas sem
   * transação correspondente). */
  spendTotal: number;
  /** Só os pontuais dessa base (fora parcelas, recorrentes e fixas) —
   * o "Gasto este mês" da Home. */
  spendOneOff: number;
  projectedBalance: number;
  /** Sobra em % da receita. */
  balancePct: number;
  installmentsOpenTotal: number;
  installmentsMonthly: number;
  installmentsCount: number;
  categories: CategorySpend[];
  cards: CardInvoice[];
  history: HistoryPoint[];
  /** Dia do mês em que a receita é recebida (dia 5 no modelo). */
  incomeDay: number;
  /** Linha do tempo do mês: receita e depois os vencimentos em ordem. */
  timeline: MonthTimelineEvent[];
  /** Vencimentos próximos agrupados no mesmo período de pagamento. */
  paymentPeriods: PaymentPeriod[];
  /** true quando a receita do mês cobre tudo que vence nele. */
  timelineCovers: boolean;
  /** Quanto falta quando não cobre (0 quando cobre). */
  timelineShortfall: number;
}

/** Um evento da linha do tempo do mês: a receita ou um vencimento. */
export interface MonthTimelineEvent {
  id: string;
  day: number;
  /** ISO 'YYYY-MM-DD'. */
  date: string;
  kind: 'income' | 'invoice' | 'bill' | 'account';
  label: string;
  detail?: string;
  /** Valor com sinal: positivo para receita, negativo para vencimento. */
  amount: number;
  /** Saldo acumulado do mês depois deste evento. */
  balanceAfter: number;
  cardId?: string;
}

/** Vencimentos próximos (até 3 dias de distância) no mesmo período. */
export interface PaymentPeriod {
  id: string;
  /** ex.: "5 a 10 de janeiro". */
  label: string;
  startDay: number;
  endDay: number;
  /** Total a pagar no período. */
  totalDue: number;
  /** Saldo do mês depois do último vencimento do período. */
  balanceAfter: number;
  /** true quando o saldo depois do período ainda é >= 0. */
  covered: boolean;
}

export interface ProjectionMonth {
  month: MonthKey;
  label: string;
  /** Tudo já comprometido: parcelas + recorrentes + contas fixas + anuais.
   * É o valor PLANEJADO (previsto) do mês. */
  committed: number;
  /** Valor REALIZADO no mês. Só existe para meses passados (antes do mês de
   * referência); o mês de referência e os meses futuros têm `null`, porque
   * ainda não aconteceram. */
  actual: number | null;
  expectedRevenue: number;
  /** Saldo previsto do mês: receita estimada − valor planejado. */
  projectedBalance: number;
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
