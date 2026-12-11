/**
 * Camada de persistência — interface do repositório.
 *
 * Duas implementações: `MemoryRepository` (src/lib/db/memory.ts, só dev,
 * sem persistência) e `PrismaFinanceRepository` (src/lib/db/prisma.ts,
 * Postgres/Supabase). `getRepository()` em src/lib/db/memory.ts devolve o
 * Prisma quando `DATABASE_URL` está definida, senão o em memória.
 */
import type {
  Card,
  FixedBill,
  Installment,
  InstallmentDef,
  InvestmentPosition,
  Transaction,
} from '@/lib/types';

export interface PluggyItemRecord {
  id: string;
  userId: string;
  itemId: string; // id da conexão na Pluggy
  connectorName?: string;
  status: string; // ACTIVE | LOGIN_ERROR | OUTDATED ...
  /** Última sincronização bem-sucedida do item (atualizada a cada sync). */
  lastSyncAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** Conta bancária / de cartão / de investimento da Pluggy, com saldo real. */
export interface AccountRecord {
  id: string;
  userId: string;
  pluggyId: string;
  itemId?: string;
  type: string; // BANK | CREDIT_CARD | INVESTMENT ...
  subtype?: string;
  name: string;
  balance: number;
  currencyCode: string;
  /** Banco identificado no sync (src/lib/banks.ts); ausente = desconhecido/manual. */
  bankKey?: string;
  bankName?: string;
  bankCode?: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Posição de investimento gravada (tabela investment_positions,
 * tarefa 11): o formato de leitura é o InvestmentPosition da UI mais
 * os campos de arquivo do sync (code/isin/issuerCNPJ/quantity/value e
 * datas), que não passeiam no bootstrap.
 */
export interface InvestmentPositionRecord extends InvestmentPosition {
  userId: string;
  itemId: string;
  code?: string;
  isin?: string;
  issuerCNPJ?: string;
  /** Preço unitário/cota, quando informado. */
  value?: number;
  quantity?: number;
  issueDate?: string;
  gracePeriodDate?: string;
}

/** Uma fonte de receita de um mês ('YYYY-MM'). */
export interface RevenueRecord {
  id: string;
  userId: string;
  month: string;
  amount: number;
  source?: string;
}

/** Categoria de gasto com a cor usada nos gráficos. */
export interface CategoryRecord {
  id: string;
  userId: string;
  name: string;
  color: string;
}

/**
 * Parcela em aberto num mês: `current` (1-based) e `remainingAmount`
 * derivam de `startMonth`/`total`/`monthlyAmount` no mês pedido.
 * Usado por MemoryRepository e PrismaFinanceRepository para devolver a
 * mesma visão que o provedor mock calcula a partir das definições.
 */
export function installmentInMonth(
  def: {
    id: string;
    name: string;
    cardId: string;
    cardName: string;
    total: number;
    monthlyAmount: number;
    startMonth: string;
    endMonth: string;
    chargeDay: number;
  },
  month: string,
): Installment | null {
  const [ya, ma] = month.split('-').map(Number);
  const [yb, mb] = def.startMonth.split('-').map(Number);
  const elapsed = (ya - yb) * 12 + (ma - mb);
  if (elapsed < 0 || elapsed >= def.total) return null; // fora do período
  const current = elapsed + 1;
  const remainingAmount = Math.round((def.total - current) * def.monthlyAmount * 100) / 100;
  return { ...def, current, remainingAmount };
}

/** Regra aprendida com uma marcação manual: toda movimentação futura com
 * a mesma descrição normalizada herda estes flags sozinha. */
export interface RecurrenceRule {
  /** Chave = descrição normalizada (ver normalizeDescription). */
  descriptionKey: string;
  isRecurring: boolean;
  isFixed: boolean;
  /** Categoria padrão aprendida (tarefa 7): descrição→categoria.
   * Ausente = regra só de recorrência/fixa. Salvar sem category
   * PRESERVA a aprendida (marcar fixa não apaga a categoria). */
  category?: string;
}

/** Flag manual numa movimentação específica (por id da transação). */
export interface TxFlag {
  txId: string;
  isRecurring?: boolean;
  isFixed?: boolean;
}

/** Meta de gasto mensal por categoria (tabela category_goals). */
export interface CategoryGoalRecord {
  id: string;
  userId: string;
  category: string;
  targetAmount: number;
}

/** Bem físico (tabela physical_assets): imóvel, veículo ou outro. */
export interface PhysicalAssetRecord {
  id: string;
  userId: string;
  name: string;
  type: string; // 'IMOVEL' | 'VEICULO' | 'OUTRO'
  value: number;
}

/**
 * Perfil do usuário (tabela users): nome, sobrenome, e-mail e foto
 * (data URI). `null` = sem valor (estado vazio honesto). `hasPassword`
 * diz se o usuário já definiu sua senha de acesso — o onboarding
 * aparece quando falta nome/sobrenome/e-mail ou a senha.
 */
export interface ProfileRecord {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  photoUrl: string | null;
  hasPassword: boolean;
}

/** Patch parcial do perfil: `undefined` = não muda; `null` limpa a foto
 * (só photoUrl pode ser limpa — nome, sobrenome e e-mail são obrigatórios
 * e `null` neles é rejeitado pela validação, porque o perfil incompleto
 * reabre o onboarding). */
export interface ProfilePatch {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
}

/**
 * Usuário para o login (tabela users): o identificador aceita o nome
 * completo (firstName + ' ' + lastName) ou o e-mail, sem diferenciar
 * maiúsculas/minúsculas; a senha é comparada com o bcryptjs.
 */
export interface LoginUserRecord {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  passwordHash: string | null;
}

export interface FinanceRepository {
  // Cartões
  listCards(userId: string): Promise<Card[]>;
  upsertCard(userId: string, card: Card): Promise<Card>;
  // Transações
  listTransactions(userId: string, month: string): Promise<Transaction[]>;
  /** Lançamentos de um intervalo de meses (inclusive) numa consulta só —
   * a base do bootstrap (rodada 3): nada de uma consulta por mês. */
  listTransactionsRange(userId: string, fromMonth: string, toMonth: string): Promise<Transaction[]>;
  /** Todos os lançamentos ligados a estes nomes de conta (accountLabel),
   * qualquer data — só para derivar o saldo de conta manual. */
  listTransactionsForAccountLabels(userId: string, labels: string[]): Promise<Transaction[]>;
  /** Uma transação pelo id, em qualquer mês — para edição/flag sem
   * depender do formato do id (ids da Pluggy não carregam o mês). */
  getTransactionById(userId: string, id: string): Promise<Transaction | null>;
  upsertTransactions(userId: string, txs: Transaction[]): Promise<number>;
  /** Lançamentos editados pelo usuário: a versão editada completa de uma
   * movimentação, indexada pelo id original. O provedor mescla com as
   * movimentações geradas (mock) ou sincronizadas (Pluggy). */
  listTxOverrides(userId: string): Promise<Transaction[]>;
  saveTxOverride(userId: string, tx: Transaction): Promise<Transaction>;
  /** Vários overrides numa ida só ao banco (categorização em lote dos
   * iguais, §8.17) — nada de um upsert sequencial por lançamento. */
  saveTxOverrides(userId: string, txs: Transaction[]): Promise<void>;
  /** Apaga o lançamento e suas referências diretas (tx_override e
   * tx_flag daquele id), sempre escopado por userId. A regra aprendida
   * genérica (recurrence_rules, por descrição) NÃO é apagada: ela vale
   * para os próximos lançamentos iguais, não só para este. Devolve
   * true se algo foi apagado. Quem decide se PODE apagar (só manual) é
   * o provedor, antes de chamar. */
  deleteTransaction(userId: string, id: string): Promise<boolean>;
  // Parcelas
  listInstallments(userId: string, month: string): Promise<Installment[]>;
  /** Definições de parcelamento que se sobrepõem ao intervalo de meses,
   * numa consulta só (a projeção calcula os meses em memória). */
  listInstallmentDefs(userId: string, fromMonth: string, toMonth: string): Promise<InstallmentDef[]>;
  upsertInstallment(userId: string, inst: Installment): Promise<Installment>;
  // Contas fixas
  listFixedBills(userId: string, month: string): Promise<FixedBill[]>;
  upsertFixedBill(userId: string, bill: FixedBill): Promise<FixedBill>;
  /** Remove uma conta fixa manual (edição/criação do usuário). Contas do
   * modelo só podem ser "excluídas" via markFixedBillDeleted. */
  deleteFixedBill(userId: string, id: string): Promise<void>;
  /** Ids de contas do modelo que o usuário excluiu (não voltam a aparecer). */
  listDeletedFixedBillIds(userId: string): Promise<string[]>;
  markFixedBillDeleted(userId: string, id: string): Promise<void>;
  /** Contas criadas/editadas pelo usuário (inclui as geradas ao confirmar
   * uma sugestão de recorrência). O provedor mescla com as do modelo. */
  listFixedBillOverrides(userId: string): Promise<FixedBill[]>;
  // Recorrência: regras aprendidas e flags manuais
  listRecurrenceRules(userId: string): Promise<RecurrenceRule[]>;
  /** Uma regra pela chave (edição/aprendizado sem listar todas, §8.17). */
  getRecurrenceRule(userId: string, descriptionKey: string): Promise<RecurrenceRule | null>;
  saveRecurrenceRule(userId: string, rule: RecurrenceRule): Promise<RecurrenceRule>;
  listTxFlags(userId: string): Promise<TxFlag[]>;
  saveTxFlag(userId: string, flag: TxFlag): Promise<TxFlag>;
  // Sugestões de recorrência já resolvidas pelo usuário
  listDismissedSuggestions(userId: string): Promise<string[]>;
  dismissSuggestion(userId: string, id: string): Promise<void>;
  listConfirmedSuggestions(userId: string): Promise<string[]>;
  confirmSuggestion(userId: string, id: string): Promise<void>;
  /** Dispensadas + confirmadas numa consulta só (bootstrap, §8.17):
   * com connection_limit=1 cada consulta extra é uma fila a mais. */
  listSuggestionResolutions(
    userId: string,
  ): Promise<{ dismissed: string[]; confirmed: string[] }>;
  // Conexões Pluggy
  listPluggyItems(userId: string): Promise<PluggyItemRecord[]>;
  savePluggyItem(item: Omit<PluggyItemRecord, 'createdAt' | 'updatedAt'>): Promise<PluggyItemRecord>;
  deletePluggyItem(id: string): Promise<void>;
  // Contas bancárias / de investimento (saldos reais da Pluggy)
  listAccounts(userId: string): Promise<AccountRecord[]>;
  upsertAccount(
    userId: string,
    account: Omit<AccountRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<AccountRecord>;
  // Metas de gasto por categoria (tabela category_goals)
  listCategoryGoals(userId: string): Promise<CategoryGoalRecord[]>;
  /** Cria ou atualiza a meta da categoria (única por usuário + categoria). */
  upsertCategoryGoal(
    userId: string,
    goal: { category: string; targetAmount: number },
  ): Promise<CategoryGoalRecord>;
  // Posições de investimento (tabela investment_positions, tarefa 11)
  /**
   * Só as CONTÁVEIS (ACTIVE, saldo > 0, BRL), maior saldo primeiro —
   * resgatada/zerada não passeia (egress) nem polui lista/total.
   * Antes da migração da tabela, devolve [] (fallback honesto).
   */
  listActiveInvestmentPositions(userId: string): Promise<InvestmentPositionRecord[]>;
  /**
   * Espelha as posições de um item: upsert de todas as que vieram do
   * sync (inclusive resgatadas/zeradas, que atualizam o status) e
   * apaga as do item que não vieram mais. Devolve quantas foram
   * gravadas, ou null quando a tabela ainda não existe (pré-migração:
   * nada gravado, o próximo sync depois da migração grava).
   */
  replaceInvestmentPositions(
    userId: string,
    itemId: string,
    positions: InvestmentPositionRecord[],
  ): Promise<number | null>;
  // Patrimônio físico (tabela physical_assets)
  listPhysicalAssets(userId: string): Promise<PhysicalAssetRecord[]>;
  createPhysicalAsset(
    userId: string,
    asset: { name: string; type: string; value: number },
  ): Promise<PhysicalAssetRecord>;
  deletePhysicalAsset(userId: string, id: string): Promise<void>;
  // Receita mensal (soma das fontes do mês; 0 quando não há nenhuma)
  getRevenue(userId: string, month: string): Promise<number>;
  /** Receita somada por mês no intervalo, numa consulta só. */
  listRevenues(userId: string, fromMonth: string, toMonth: string): Promise<{ month: string; amount: number }[]>;
  upsertRevenue(userId: string, month: string, amount: number, source?: string): Promise<RevenueRecord>;
  // Categorias (paleta por nome; a transação guarda a categoria como texto)
  listCategories(userId: string): Promise<CategoryRecord[]>;
  upsertCategory(userId: string, name: string, color: string): Promise<CategoryRecord>;
  // Pagamento de contas fixas no mês (a fixa marcada como paga)
  listPaidFixedBills(userId: string, month: string): Promise<string[]>;
  markFixedBillPaid(userId: string, billId: string, month: string): Promise<void>;
  // Perfil do usuário (tabela users): nome + sobrenome + e-mail + foto.
  // getProfile devolve nulls quando não há perfil.
  getProfile(userId: string): Promise<ProfileRecord>;
  updateProfile(userId: string, patch: ProfilePatch): Promise<ProfileRecord>;
  // Login por usuário (tabela users): busca por nome completo ou e-mail
  // (case-insensitive, normalizado na implementação); devolve null quando
  // não há usuário com esse identificador ou sem senha definida.
  findLoginUser(identifier: string): Promise<LoginUserRecord | null>;
  getLoginUserById(id: string): Promise<LoginUserRecord | null>;
  /** true quando algum usuário já tem senha definida. */
  hasAnyPassword(): Promise<boolean>;
  /**
   * Define a senha do usuário SÓ quando ele ainda não tem uma (a
   * primeira senha). Devolve false quando já havia senha (não sobrescreve)
   * — a troca de senha de quem já tem uma não existe neste fluxo.
   */
  setPasswordIfUnset(userId: string, passwordHash: string): Promise<boolean>;
  /**
   * Troca o hash da senha de quem JÁ tem uma (tela Segurança, rodada 3
   * entrega 4). A rota confere a senha atual antes; aqui só grava.
   * Devolve false quando o usuário não existe.
   */
  updatePasswordHash(userId: string, passwordHash: string): Promise<boolean>;
}
