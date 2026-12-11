import type {
  AccountSummary,
  Card,
  CategoryGoal,
  ClosingChecklistItem,
  DashboardData,
  DescriptionHint,
  FixedBill,
  Installment,
  InvestmentPosition,
  MonthKey,
  MonthSummary,
  PaymentMethod,
  PhysicalAsset,
  ProjectionMonth,
  RecurrenceSuggestion,
  Transaction,
  UserProfile,
} from '@/lib/types';

/** Tudo que o shell precisa num carregamento só (rodada 3, entrega 1):
 * uma chamada, um dataset, números derivados da mesma definição. */
export interface BootstrapData extends DashboardData {
  month: MonthKey;
  transactions: Transaction[];
  suggestions: RecurrenceSuggestion[];
  accounts: AccountSummary[];
  physicalAssets: PhysicalAsset[];
  /** Posições de investimento CONTÁVEIS (ACTIVE, saldo > 0, BRL),
   *  maior saldo primeiro — histórico resgatado/zerado não passeia
   *  no payload (tarefa 11, egress enxuto). */
  investmentPositions: InvestmentPosition[];
  pluggyCount: number;
  /** Conexões ativas/inativas com a última sincronização (§8.15):
   *  é o que decide o auto-sync ao abrir Cartões/Movimentações e o
   *  rótulo honesto "Atualizado às …". Sem segredo: só id/status/hora. */
  connections: { itemId: string; status: string; lastSyncAt?: string }[];
  bills: { fixed: FixedBill[]; recurringOnly: FixedBill[] };
  goals: CategoryGoal[];
  descriptionHints: DescriptionHint[];
  /** Fila de categorização (tarefa 7): lançamentos aguardando ele
   * escolher uma categoria padrão, mais recentes primeiro (teto de
   * 300 no payload; o total real vai em pendingCategorizationCount). */
  pendingCategorization: Transaction[];
  pendingCategorizationCount: number;
  isEmpty: boolean;
}

/** Resultado de categorizar um lançamento na revisão (tarefa 7). */
export interface CategorizeResult {
  transaction: Transaction;
  /** Quantos OUTROS pendentes com a mesma descrição saíram da fila junto. */
  appliedTo: number;
  /** true = regra descrição→categoria aprendida (descrição não genérica). */
  learned: boolean;
  /** Pendentes restantes na janela carregada, após esta escolha. */
  remainingPending: number;
}

/**
 * Contrato de dados do dashboard. A UI e as rotas de API só conhecem esta
 * interface — trocar a fonte de dados (mock → Pluggy → banco) não muda nada
 * na tela.
 */
export interface FinanceProvider {
  /** Carregamento único do shell: dashboard + movimentações + contas +
   * metas + patrimônio + conexões, de um dataset só. */
  getBootstrap(month: MonthKey): Promise<BootstrapData>;
  /** Dashboard (summary/cards/installments/fixed/projection/checklist)
   * de um dataset só, com o horizonte de projeção pedido. */
  getDashboard(month: MonthKey, projectionMonths: number): Promise<DashboardData & { isEmpty: boolean }>;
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
    /** false = só recorrente (não entra no total de fixas); omitido = fixa. */
    isFixed?: boolean;
    isRecurring?: boolean;
    detail?: string;
    /** Primeiro mês de ocorrência; omitido = mês corrente. */
    startMonth?: MonthKey;
    /** Último mês de ocorrência (prazo); null/omitido = sem prazo. */
    endMonth?: MonthKey | null;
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
      startMonth: MonthKey;
      /** null limpa o prazo (volta a repetir sem prazo definido). */
      endMonth: MonthKey | null;
    }>,
  ): Promise<FixedBill>;
  /** Sem escopo: exclui o cadastro inteiro (compatibilidade). Com
   * escopo a partir de um mês (§8.13): 'month' apaga só a ocorrência
   * daquele mês; 'fromMonth' apaga daquele mês em diante, sem tocar
   * nos meses passados já consolidados. */
  deleteFixedBill(
    id: string,
    scope?: 'month' | 'fromMonth',
    month?: MonthKey,
  ): Promise<void>;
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
  /** Exclui um lançamento MANUAL (criado no app) e suas referências
   * (flag e override daquele lançamento; a regra aprendida genérica por
   * descrição fica). Importado da conexão com o banco é recusado com
   * erro amigável; inexistente ou de outro usuário, "não encontrada"
   * (sem vazar existência alheia). `ownerId` é o userId da sessão: os
   * dados da casa são do usuário 'default' — sessão de outro usuário
   * não enxerga nem exclui nada. */
  deleteTransaction(id: string, ownerId?: string): Promise<void>;
  /** Categoriza um lançamento (revisão da fila, tarefa 7): só categoria
   * padrão; salva como override (vence sync/regra), aprende a regra
   * descrição→categoria quando a descrição não é genérica e aplica aos
   * outros pendentes com a mesma descrição. Não exige instrumento —
   * classificar importado é permitido, não é editar o dado do banco. */
  categorizeTransaction(id: string, category: string): Promise<CategorizeResult>;
  resolveSuggestion(
    id: string,
    action: 'confirm' | 'dismiss',
    kind?: 'fixed' | 'recurring',
  ): Promise<{ suggestion: RecurrenceSuggestion; bill: FixedBill | null }>;
  // ── Versão 2 (Fase 0) ──
  /** Cria um lançamento manual (receita ou despesa). Não cria override:
   * o lançamento novo é uma Transaction real. */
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
  }): Promise<Transaction>;
  /** Saldos persistidos das contas (lidos do banco, nunca da Pluggy ao
   * vivo). Sem contas, devolve [] — nunca saldo inventado. */
  getAccounts(): Promise<AccountSummary[]>;
  /** Cria conta manual (corrente/poupança/carteira, saldo inicial e
   * pagamento na hora ou dia fixo no mês seguinte). Nome duplicado é
   * rejeitado: o lançamento liga na conta pelo nome (accountLabel). */
  createAccount(input: {
    name: string;
    kind: 'corrente' | 'poupanca' | 'carteira';
    initialBalance?: number;
    dueDay: number;
  }): Promise<AccountSummary>;
  /** Metas de gasto por categoria (tabela category_goals). */
  getCategoryGoals(): Promise<CategoryGoal[]>;
  /** Cria ou atualiza a meta da categoria. */
  setCategoryGoal(category: string, targetAmount: number): Promise<CategoryGoal>;
  /** Atualiza a meta existente pelo id (404 quando não existe). */
  updateCategoryGoal(id: string, targetAmount: number): Promise<CategoryGoal>;
  /** Patrimônio físico (tabela physical_assets). */
  listPhysicalAssets(): Promise<PhysicalAsset[]>;
  createPhysicalAsset(input: {
    name: string;
    type: PhysicalAsset['type'];
    value: number;
  }): Promise<PhysicalAsset>;
  deletePhysicalAsset(id: string): Promise<void>;
  /** Cria um cartão manual (nome, final, limite, fechamento, vencimento). */
  createCard(input: {
    name: string;
    last4: string;
    limit: number;
    closeDay: number;
    dueDay: number;
    gradient: Card['gradient'];
    variant?: string;
  }): Promise<Card>;
  /** Perfil do usuário (tabela users): nome + sobrenome + e-mail + foto.
   * Sem perfil, os campos são null. */
  getProfile(): Promise<UserProfile>;
  /** Atualiza o perfil (patch parcial; `null` limpa a foto). Rejeita
   * nome/sobrenome/e-mail vazios ou inválidos e foto inválida ou grande
   * demais. */
  updateProfile(patch: Partial<UserProfile>): Promise<UserProfile>;
}
