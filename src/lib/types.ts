/**
 * Tipos centrais do app. Tudo aqui é o "contrato" que os provedores de dados
 * (mock, Pluggy, banco de dados) precisam cumprir — a UI só conhece estes
 * tipos, nunca o formato cru da Pluggy ou do banco.
 */

export type MonthKey = string; // 'YYYY-MM', ex.: '2026-12'

/**
 * A conta é a conta de um cartão de crédito conectado? O saldo dela é
 * DÍVIDA (consumido do limite), nunca saldo em conta — somá-lo no
 * "Saldo em contas"/patrimônio inflaria o número (achado da rodada
 * 3.7 com a primeira conexão real: R$ 10.424,24 de fatura entrando
 * como saldo positivo).
 */
export function isCreditCardAccount(a: { type: string; subtype?: string }): boolean {
  return a.type === 'CREDIT_CARD' || a.type === 'CREDIT' || a.subtype === 'CREDIT_CARD';
}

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
  /**
   * Skin do cartão: chave do banco identificado (src/lib/banks.ts —
   * 'nubank', 'nubank-ultraviolet', 'itau', 'bradesco'...) ou cor
   * manual legada ('nubank' | 'btg' | 'xp' | 'itau' | 'default', as
   * opções de cor do cartão manual). Cartão conectado: quem manda é a
   * identificação do banco; manual: a cor escolhida pelo usuário.
   */
  gradient: string;
  /**
   * Limite EFETIVO: o "Limite ajustado" quando o cliente personalizou
   * o teto, senão o limite total (ver src/lib/card-limits.ts).
   * Consumido + disponível fecham com este valor. 0 = não informado.
   */
  limit: number;
  /** Dia de fechamento 1–31; 0 = banco não informou (só conectado). */
  closeDay: number;
  /** Dia de vencimento 1–31; 0 = banco não informou (só conectado). */
  dueDay: number;
  /** Custo recorrente mensal que cai sempre neste cartão (assinaturas etc.). */
  recurringCost: number;
  // ── Cartão conectado (Open Finance): dados que vêm do banco ──
  /** true = cartão de uma conexão com o banco (sem edição manual). */
  connected?: boolean;
  /** Chave do banco identificado (src/lib/banks.ts). */
  bankKey?: string;
  /** Nome curto do banco identificado (ex.: "Nubank"). */
  bankName?: string;
  /** Limite total do banco (creditLimit), quando informado. */
  totalLimit?: number;
  /** "Limite ajustado" (customizedLimitAmount), só quando existe. */
  adjustedLimit?: number;
  /** Consumido/bloqueado agora, como o banco informou. */
  usedLimit?: number;
  /** Disponível agora, como o banco informou. */
  availableLimit?: number;
  /** Pagamento mínimo da fatura, quando informado. */
  minimumPayment?: number;
  /** Finais dos cartões adicionais (ex.: ["8723"]). */
  additionalLast4?: string[];
  /** false = fechamento não informado pelo banco (closeDay é fallback de cálculo). */
  closeDayKnown?: boolean;
}

export interface CardInvoice {
  cardId: string;
  /** Total da fatura do mês selecionado: soma dos gastos do ciclo que fecha
   * nele (movimentações por data + parcelas que caem no ciclo). */
  invoiceTotal: number;
  /**
   * % do limite efetivo consumido. Cartão conectado: consumido real do
   * banco ÷ limite ajustado (ou total). Manual: fatura ÷ limite.
   */
  limitUsedPct: number;
  /** Consumido do limite (banco, no conectado; fatura, no manual). */
  usedLimit: number;
  /** Disponível do limite efetivo. */
  availableLimit: number;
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
  /** Fatura do ciclo de CONSUMO do mês selecionado (§8.13): a que vence
   * no mês seguinte, até o momento (lançado − estornos) — o mesmo valor
   * da Home/Movimentações para este cartão, em qualquer mês navegável.
   * É o que o detalhe do cartão mostra como "Fatura atual/de {mês}";
   * `invoiceTotal` acima é o ciclo que FECHA no mês (base de limite). */
  expensePostedTotal: number;
  expenseCycleStart: string;
  expenseCycleEnd: string;
  expenseDueDate: string;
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
  /** Banco identificado da conta conectada (src/lib/banks.ts). */
  bankKey?: string;
  bankName?: string;
  /** Código de compensação (ex.: "260"), quando informado. */
  bankCode?: string;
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

/**
 * Posição de investimento individual vinda da conexão com o banco
 * (tabela investment_positions, tarefa 11): CDB, LCI, fundo etc., no
 * padrão da API de investimentos (type/subtype, balance, amount,
 * amountOriginal, amountProfit, amountWithdrawal, taxes, rate/
 * rateType/fixedAnnualRate, dueDate, issuer, status).
 *
 * O bootstrap só carrega posições CONTÁVEIS: status ACTIVE, saldo > 0
 * e moeda BRL (ver src/lib/investments.ts). Posição resgatada
 * (TOTAL_WITHDRAWAL) ou zerada é histórico no banco do provedor —
 * nunca aparece na lista nem entra em total nenhum.
 */
export interface InvestmentPosition {
  id: string;
  /** Conexão (item) de origem — liga a posição à conta INVESTMENT do
   * mesmo item para não contar duas vezes (ver computeWealth). */
  itemId?: string;
  /** Nome como o banco apresenta (ex.: "CDB - BANCO EXEMPLO S.A."). */
  name: string;
  /** FIXED_INCOME | MUTUAL_FUND | EQUITY | SECURITY | COE | ETF | OTHER */
  type: string;
  /** CDB | LCI | LCA | TREASURY | ... quando informado. */
  subtype?: string;
  currencyCode: string;
  /** Saldo atual da posição (valor real hoje) — é o que conta no patrimônio. */
  balance: number;
  /** Valor bruto atual, antes de impostos, quando informado. */
  amount?: number;
  /** Valor aplicado (original), quando informado. */
  amountOriginal?: number;
  /** Rendimento como o banco informou, quando informado. */
  amountProfit?: number;
  /** Líquido disponível para saque, quando informado. */
  amountWithdrawal?: number;
  /** Impostos (IR etc.), quando informados. */
  taxes?: number;
  taxes2?: number;
  /** Taxa contratada (ex.: 120 = 120% do índice), quando informada. */
  rate?: number;
  /** Índice da taxa: CDI | SELIC | IPCA | IGPM | ... */
  rateType?: string;
  /** Periodicidade da taxa como veio (DAILY | YEARLY | ...), quando informada. */
  ratePeriodicity?: string;
  /** Taxa fixa anual (prefixado ou spread sobre índice), quando informada. */
  fixedAnnualRate?: number;
  /** Isento de imposto (LCI/LCA/CRI/CRA...), quando informado. */
  taxExempt?: boolean;
  /** Emissor (ex.: banco do CDB), quando informado. */
  issuer?: string;
  /** Vencimento 'YYYY-MM-DD', quando informado. */
  dueDate?: string;
  /** Data da aplicação 'YYYY-MM-DD', quando informada. */
  purchaseDate?: string;
  /** ACTIVE | PENDING | TOTAL_WITHDRAWAL */
  status?: string;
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
  /** true = aguardando categorização (tarefa 7): a categoria da conexão
   * não teve correspondência clara com uma padrão e ele ainda não
   * classificou. `category` vale 'A categorizar' (estado, não
   * categoria selecionável) até a revisão. */
  categoryPending?: boolean;
  /** Rótulo cru que o banco deu, só quando pendente — pista na revisão
   * ("o banco chamou de …"), nunca exibido como categoria do app. */
  bankCategory?: string;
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
  /** Primeiro mês de ocorrência ('YYYY-MM', mês de CONSUMO — o mês em
   * que ela entra no Total despesas; no cartão, o ciclo cuja fatura
   * vence no mês seguinte). Ausente = cadastro legado, vale desde
   * sempre (não reescreve meses passados). Cadastro novo nasce com o
   * mês selecionado. */
  startMonth?: MonthKey;
  /** Último mês de ocorrência (prazo final), inclusive. null/ausente =
   * sem prazo definido, repete até ele cancelar. */
  endMonth?: MonthKey | null;
  /** Meses de ocorrência excluídos um a um ("apagar só a deste mês"),
   * sem afetar os demais. */
  skippedMonths?: MonthKey[];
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
  /** Soma das faturas ATÉ O MOMENTO que vencem no mês SEGUINTE ao
   * selecionado — lançado − estornos do ciclo consumido no mês
   * (§8.9 + §8.11, sem parcelas a lançar; ex.: fecha 03/vence 10,
   * dezembro soma o ciclo 04/dez–03/jan vencido 10/jan). */
  totalCards: number;
  /** Contas fixas do mês, fora do cartão (as pagas no cartão já estão
   * dentro da fatura e não somam aqui, para não contar duas vezes). */
  totalFixed: number;
  /** Débitos de conta (manual/conectada) e órfãos legados (sem cartão
   * nem conta) LANÇADOS no mês, sem o débito "Pagamento de fatura"
   * (a fatura já conta pelo ciclo). */
  totalAccount: number;
  /** totalCards + totalFixed + totalAccount — o TOTAL GERAL do mês
   * de consumo ATÉ O MOMENTO (§8.11): Saldo previsto, categorias e
   * histórico. NÃO é o número grande (§8.15, decisão do Meykson):
   * o hero é só a soma das faturas do ciclo (heroTotal); o total
   * geral aparece como linha secundária rotulada. A projeção/
   * Comprometido usa a base de compromisso (este total + parcelas
   * do ciclo a lançar). */
  totalExpenses: number;
  /** Número grande da Home/Movimentações/Análise (§8.15): soma das
   * faturas atuais dos cartões no ciclo do mês, até o momento
   * (= totalCards). Com um cartão, exatamente a fatura atual dele
   * — o valor que o banco mostra. Conta/manual/fixas fora daqui. */
  heroTotal: number;
  /** Total geral do mês (= totalExpenses), só linha secundária. */
  generalTotal: number;
  /** Fixas/recorrentes do ciclo/mês fora da fatura já lançada
   * (§8.15): Saldo previsto = saldo atual + receita prevista −
   * heroTotal − cycleFixedTotal. Conta/manual fora do ciclo não
   * entra no Saldo previsto. */
  cycleFixedTotal: number;
  /** Decomposição exata do Total despesas (§8.11): fecha centavo a
   * centavo — cartões (fatura atual até o momento: lançado no ciclo
   * − estornos) + conta/manual do mês + fixas do mês =
   * totalExpenses. É o que a Home mostra sob o total; a linha de
   * cartão é o mesmo valor da "Fatura atual" de Movimentações. */
  expenseBreakdown: {
    cards: {
      cardId: string;
      cardName: string;
      cycleStart: string;
      cycleEnd: string;
      dueDate: string;
      /** Débitos já lançados no ciclo. */
      launchedTotal: number;
      /** Estornos/créditos do ciclo abatendo (sem pagamento recebido). */
      creditsTotal: number;
      /** Parcelas do ciclo ainda sem lançamento — FORA do total;
       * compromisso futuro (Parcelas/projeção), nunca do hero. */
      installmentsTotal: number;
      /** Fixas/recorrentes do cartão ainda sem lançamento no ciclo —
       * FORA do total; compromisso futuro (projeção), como parcelas. */
      fixedToPostTotal: number;
      /** Fatura atual até o momento: launchedTotal − creditsTotal. */
      total: number;
    }[];
    totalCards: number;
    accountTotal: number;
    accountCount: number;
    fixedTotal: number;
    fixedCount: number;
    /** Fixas/recorrentes ainda a lançar no mês (cartão + recorrente
     * fora do cartão) — só compromisso/projeção, fora do hero. */
    fixedToPostTotal: number;
    totalExpenses: number;
  };
  /** Alias de totalExpenses (compatibilidade de API). */
  totalToPay: number;
  /** Receita fixa/recorrente cadastrada ainda a receber no mês
   * (0 sem cadastro ou já recebida — já está no saldo atual). */
  expectedRevenue: number;
  /** Gasto do mês na mesma base das categorias = totalExpenses. */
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
  /** Janela do ciclo de cada cartão no Total despesas do mês
   * (fatura que vence no mês seguinte) — rótulo em Movimentações. */
  expenseCycles: {
    cardId: string;
    cardName: string;
    cycleStart: string;
    cycleEnd: string;
    dueDate: string;
  }[];
  cards: CardInvoice[];
  history: HistoryPoint[];
  /** Dia do mês em que a receita é recebida (dia 5 no modelo). */
  incomeDay: number;
  /** Linha do tempo do mês (base de CAIXA): receita e os vencimentos
   * que caem no mês — a fatura vencida no mês é despesa do mês
   * anterior no cartão. Rotulada assim na Home/Análise. */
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
  /** Total que vence no período (base de caixa). */
  totalDue: number;
  /** Saldo do mês depois do último vencimento do período. */
  balanceAfter: number;
  /** true quando o saldo depois do período ainda é >= 0. */
  covered: boolean;
}

export interface ProjectionMonth {
  month: MonthKey;
  label: string;
  /** Compromisso do mês de consumo (§8.11): Total despesas até o
   * momento + parcelas do ciclo ainda a lançar — base do Fluxo de
   * Caixa e do Comprometido 6 meses, rotulada como compromisso
   * (difere do hero da Home pelas parcelas a lançar). */
  committed: number;
  /** Total despesas REALIZADO (lançado) no mês. Só existe para meses
   * passados; o mês de referência e os futuros têm `null`. */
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
