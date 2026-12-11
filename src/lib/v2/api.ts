/**
 * Cliente de dados da versão 2 — fetch tipado para as rotas da API real.
 *
 * Sem dados fictícios: nenhuma constante, nenhum valor padrão inventado —
 * respostas vazias continuam vazias (o servidor devolve estados vazios
 * honestos, ex.: { accounts: [] }). Todo número exibido vem da API ou é
 * derivado dela (ver docs/port-v2-plan.md, "zero dados fictícios").
 */
import type {
  AccountSummary,
  Card,
  CategoryGoal,
  DashboardData,
  DescriptionHint,
  FixedBill,
  PaymentMethod,
  InvestmentPosition,
  PhysicalAsset,
  RecurrenceSuggestion,
  Transaction,
} from '@/lib/types';
import { friendlyErrorMessage, isFriendlyErrorMessage } from '@/lib/friendly-error';
import { syncRetryDelayMs } from '@/lib/v2/auto-sync';

/**
 * Item 14 da finalização (2026-12-10): segunda barreira contra texto
 * técnico na tela. O servidor já devolve só mensagens amigáveis, mas o
 * cliente não confia cegamente: mensagens fora da lista conhecida viram o
 * genérico, e falha de rede (o `fetch` lança `TypeError`) vira texto claro
 * em português. O detalhe técnico nunca é interpolado na interface.
 */
export function friendlyError(err: unknown, fallback: string): string {
  return err instanceof Error ? friendlyErrorMessage(err, fallback) : fallback;
}

export { isFriendlyErrorMessage };

export interface DashboardResponse extends DashboardData {
  provider: 'mock' | 'db';
  isEmpty: boolean;
}

/** Resposta do carregamento único do shell (GET /api/bootstrap). */
export interface BootstrapResponse extends DashboardResponse {
  month: string;
  transactions: Transaction[];
  suggestions: RecurrenceSuggestion[];
  accounts: AccountSummary[];
  physicalAssets: PhysicalAsset[];
  /** Posições contáveis (tarefa 11); ausente em resposta antiga = []. */
  investmentPositions?: InvestmentPosition[];
  pluggyCount: number;
  /** Conexões + última sincronização (§8.15); ausente em resposta antiga. */
  connections?: { itemId: string; status: string; lastSyncAt?: string }[];
  bills: FixedBillsResponse;
  goals: CategoryGoal[];
  descriptionHints: DescriptionHint[];
  pendingCategorization: Transaction[];
  pendingCategorizationCount: number;
}

export interface TransactionsResponse {
  transactions: Transaction[];
  suggestions: RecurrenceSuggestion[];
}

async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch (err) {
    // Abort nosso (bootstrap substituído por uma navegação mais nova,
    // §8.17): sobe como está para quem chamou descartar em silêncio —
    // nunca vira erro na tela nem retry.
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    // Falha de rede (sem resposta do servidor): texto claro, sem o
    // TypeError cru ("Failed to fetch") na tela.
    throw new Error('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.');
  }
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Sessão encerrada/expirada (ex.: este aparelho foi desconectado em
    // Segurança de outro aparelho): volta para o login em vez de
    // mostrar erro em cima de dados velhos (entrega 4).
    if (
      res.status === 401 &&
      typeof window !== 'undefined' &&
      !window.location.pathname.startsWith('/login')
    ) {
      window.location.href = '/login';
    }
    const serverMessage =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : '';
    // Só a mensagem amigável do servidor passa; qualquer outro texto
    // (ex.: detalhe de infra que escapou) vira o genérico. O status vai
    // junto (propriedade, não texto) para o shell decidir retry: só
    // falha transitória (rede/5xx) repete; 4xx não.
    const err = new Error(
      friendlyErrorMessage(new Error(serverMessage), 'Não foi possível completar essa ação. Tente de novo.'),
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

// ── Dashboard e movimentações (rotas existentes) ─────────────────────────

export async function fetchDashboard(
  month: string,
  projectionMonths = 60,
): Promise<DashboardResponse> {
  return apiFetch<DashboardResponse>(
    `/api/dashboard?month=${encodeURIComponent(month)}&projectionMonths=${projectionMonths}`,
  );
}

export async function fetchBootstrap(
  month: string,
  signal?: AbortSignal,
): Promise<BootstrapResponse> {
  return apiFetch<BootstrapResponse>(`/api/bootstrap?month=${encodeURIComponent(month)}`, {
    signal,
  });
}

export async function fetchTransactions(month: string): Promise<TransactionsResponse> {
  return apiFetch<TransactionsResponse>(`/api/transactions?month=${encodeURIComponent(month)}`);
}

export interface CreateTransactionInput {
  description: string;
  amount: number;
  date: string;
  category: string;
  type: 'DEBIT' | 'CREDIT';
  cardId?: string;
  channel?: 'cartao' | 'pix' | 'boleto' | 'debito';
  accountLabel?: string;
  isRecurring?: boolean;
  isFixed?: boolean;
}

export async function createTransaction(input: CreateTransactionInput): Promise<Transaction> {
  const { transaction } = await apiFetch<{ transaction: Transaction }>('/api/transactions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return transaction;
}

// ── Movimentações — edição, marcação e sugestões (Fase 2) ───────────────

export interface UpdateTransactionPatch {
  description?: string;
  amount?: number;
  date?: string;
  category?: string;
  cardId?: string;
  channel?: 'cartao' | 'pix' | 'boleto' | 'debito';
  accountLabel?: string;
  type?: 'DEBIT' | 'CREDIT';
  isRecurring?: boolean;
  isFixed?: boolean;
}

export async function updateTransaction(
  id: string,
  patch: UpdateTransactionPatch,
): Promise<Transaction> {
  const { transaction } = await apiFetch<{ transaction: Transaction }>(
    `/api/transactions/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );
  return transaction;
}

/** Categoriza na revisão da fila (POST /api/transactions/categorize):
 * aprende a regra e aplica aos iguais pendentes. */
export interface CategorizeResult {
  transaction: Transaction;
  appliedTo: number;
  learned: boolean;
  remainingPending: number;
}

export async function categorizeTransaction(
  id: string,
  category: string,
): Promise<CategorizeResult> {
  return apiFetch<CategorizeResult>('/api/transactions/categorize', {
    method: 'POST',
    body: JSON.stringify({ id, category }),
  });
}

/** Exclui um lançamento manual (DELETE /api/transactions/[id]).
 * Importado do banco é recusado pelo servidor com erro amigável. */
export async function deleteTransaction(id: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function flagTransaction(
  id: string,
  flags: { isRecurring?: boolean; isFixed?: boolean },
): Promise<Transaction> {
  const { transaction } = await apiFetch<{ transaction: Transaction }>('/api/transactions/flag', {
    method: 'POST',
    body: JSON.stringify({ id, ...flags }),
  });
  return transaction;
}

export async function resolveSuggestion(
  id: string,
  action: 'confirm' | 'dismiss',
  kind?: 'fixed' | 'recurring',
): Promise<{ suggestion: RecurrenceSuggestion; bill: unknown }> {
  return apiFetch<{ suggestion: RecurrenceSuggestion; bill: unknown }>(
    '/api/recurrence/suggestions',
    { method: 'POST', body: JSON.stringify({ id, action, kind }) },
  );
}

// ── Contas (G2) ──────────────────────────────────────────────────────────

export async function fetchAccounts(): Promise<AccountSummary[]> {
  const { accounts } = await apiFetch<{ accounts: AccountSummary[] }>('/api/accounts');
  return accounts;
}

/** Cria conta manual (POST /api/accounts). dueDay 0 = na hora (Pix). */
export async function createAccount(input: {
  name: string;
  kind: 'corrente' | 'poupanca' | 'carteira';
  initialBalance?: number;
  dueDay: number;
}): Promise<AccountSummary> {
  const { account } = await apiFetch<{ account: AccountSummary }>('/api/accounts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return account;
}

// ── Pluggy (contagem de conexões — só o número, para o aviso da Home) ──

export async function fetchPluggyItemCount(): Promise<number> {
  const { items } = await apiFetch<{ items: unknown[] }>('/api/pluggy/items');
  return items.length;
}

// ── Metas por categoria (G3) ─────────────────────────────────────────────

export async function fetchCategoryGoals(): Promise<CategoryGoal[]> {
  const { goals } = await apiFetch<{ goals: CategoryGoal[] }>('/api/category-goals');
  return goals;
}

export async function setCategoryGoal(
  category: string,
  targetAmount: number,
): Promise<CategoryGoal> {
  const { goal } = await apiFetch<{ goal: CategoryGoal }>('/api/category-goals', {
    method: 'POST',
    body: JSON.stringify({ category, targetAmount }),
  });
  return goal;
}

export async function updateCategoryGoal(
  id: string,
  targetAmount: number,
): Promise<CategoryGoal> {
  const { goal } = await apiFetch<{ goal: CategoryGoal }>('/api/category-goals', {
    method: 'PUT',
    body: JSON.stringify({ id, targetAmount }),
  });
  return goal;
}

// ── Patrimônio físico (G4) ───────────────────────────────────────────────

export async function fetchPhysicalAssets(): Promise<PhysicalAsset[]> {
  const { assets } = await apiFetch<{ assets: PhysicalAsset[] }>('/api/physical-assets');
  return assets;
}

export async function createPhysicalAsset(input: {
  name: string;
  type: PhysicalAsset['type'];
  value: number;
}): Promise<PhysicalAsset> {
  const { asset } = await apiFetch<{ asset: PhysicalAsset }>('/api/physical-assets', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return asset;
}

export async function deletePhysicalAsset(id: string): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/physical-assets', {
    method: 'DELETE',
    body: JSON.stringify({ id }),
  });
}

// ── Cartões (G5) ─────────────────────────────────────────────────────────

export async function fetchCards(): Promise<Card[]> {
  const { cards } = await apiFetch<{ cards: Card[] }>('/api/cards');
  return cards;
}

export async function updateCard(
  id: string,
  patch: { closeDay?: number; dueDay?: number },
): Promise<Card> {
  const { card } = await apiFetch<{ card: Card }>(
    `/api/cards/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );
  return card;
}

export async function createCard(input: {
  name: string;
  last4: string;
  limit: number;
  closeDay: number;
  dueDay: number;
  gradient: Card['gradient'];
  variant?: string;
}): Promise<Card> {
  const { card } = await apiFetch<{ card: Card }>('/api/cards', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return card;
}

// ── Contas fixas (Fase 4) ───────────────────────────────────────────────

export interface FixedBillsResponse {
  fixed: FixedBill[];
  recurringOnly: FixedBill[];
}

export async function fetchFixedBills(month: string): Promise<FixedBillsResponse> {
  const data = await apiFetch<FixedBillsResponse>(
    `/api/fixed-bills?month=${encodeURIComponent(month)}`,
  );
  return { fixed: data.fixed ?? [], recurringOnly: data.recurringOnly ?? [] };
}

export interface FixedBillInput {
  name: string;
  amount: number;
  day: number;
  paymentMethod: PaymentMethod;
  cardId?: string;
  /** true = conta fixa (entra no total e na projeção); false = só recorrente. */
  isFixed?: boolean;
  isRecurring?: boolean;
  detail?: string;
  /** Primeiro mês de ocorrência ('YYYY-MM'). */
  startMonth?: string;
  /** Último mês (prazo); null = sem prazo definido. */
  endMonth?: string | null;
}

export async function createFixedBill(input: FixedBillInput): Promise<FixedBill> {
  const { bill } = await apiFetch<{ bill: FixedBill }>('/api/fixed-bills', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return bill;
}

export async function updateFixedBill(
  id: string,
  patch: Partial<FixedBillInput>,
): Promise<FixedBill> {
  const { bill } = await apiFetch<{ bill: FixedBill }>(
    `/api/fixed-bills/${encodeURIComponent(id)}`,
    { method: 'PUT', body: JSON.stringify(patch) },
  );
  return bill;
}

export async function deleteFixedBill(
  id: string,
  scope?: 'month' | 'fromMonth',
  month?: string,
): Promise<void> {
  const qs = scope
    ? `?scope=${scope}&month=${encodeURIComponent(month ?? '')}`
    : '';
  await apiFetch<{ ok: boolean }>(`/api/fixed-bills/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE',
  });
}

// ── Perfil (G7 — persistente no banco desde o item 2 da finalização) ─

import type { UserProfile } from '@/lib/types';

export async function fetchProfile(): Promise<UserProfile> {
  const { profile } = await apiFetch<{ profile: UserProfile }>('/api/profile');
  return profile;
}

export async function updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
  const { profile } = await apiFetch<{ profile: UserProfile }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return profile;
}

// ── Auth por usuário (Tarefa 2) ─────────────────────────────────────────

export async function fetchSetupStatus(): Promise<{
  needsSetup: boolean;
  unavailable?: boolean;
}> {
  return apiFetch<{ needsSetup: boolean; unavailable?: boolean }>('/api/auth/setup-status');
}

export interface SetupAccountInput {
  firstName: string;
  lastName: string;
  email: string;
  photoUrl?: string | null;
  password: string;
  passwordConfirm: string;
}

/** Primeiro acesso: cria a conta (perfil + primeira senha) e entra. */
export async function setupAccount(input: SetupAccountInput): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Define a senha de quem está logado mas ainda não tem uma. */
export async function setPassword(password: string, passwordConfirm: string): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth/set-password', {
    method: 'POST',
    body: JSON.stringify({ password, passwordConfirm }),
  });
}

// ── Segurança: troca de senha + sessões por aparelho (entrega 4) ───────

/** Troca a senha de acesso; revoga as outras sessões no servidor. */
export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
  newPasswordConfirm: string;
}): Promise<{ sessionsEnabled: boolean }> {
  return apiFetch<{ ok: boolean; sessionsEnabled: boolean }>(
    '/api/account/change-password',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

/** Um aparelho com sessão ativa, como devolve GET /api/account/sessions. */
export interface DeviceSession {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

/**
 * Lista real de aparelhos conectados. `enabled: false` = o registro
 * por aparelho ainda não foi ativado no servidor (migração pendente);
 * a tela mostra esse estado honesto, sem lista fingida.
 */
export async function fetchDeviceSessions(): Promise<{
  enabled: boolean;
  sessions: DeviceSession[];
}> {
  return apiFetch<{ enabled: boolean; sessions: DeviceSession[] }>(
    '/api/account/sessions',
  );
}

/** Desconecta um aparelho específico (ele volta para o login). */
export async function revokeDeviceSession(sessionId: string): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/account/sessions', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });
}

/** Desconecta todos os outros aparelhos, mantendo este. */
export async function revokeOtherDeviceSessions(): Promise<{ revoked: number }> {
  return apiFetch<{ ok: boolean; revoked: number }>('/api/account/sessions', {
    method: 'POST',
    body: JSON.stringify({ others: true }),
  });
}

// ── Pluggy (Fase 3: integração "N de 5" + sync por cartão) ─────────────

/** Item Pluggy como devolve GET /api/pluggy/items (lastSyncAt em ISO). */
export interface PluggyItem {
  id: string;
  itemId: string;
  connectorName?: string;
  status: string;
  lastSyncAt?: string | null;
}

export async function fetchPluggyItems(): Promise<PluggyItem[]> {
  const { items } = await apiFetch<{ items: PluggyItem[] }>('/api/pluggy/items');
  return items;
}

/** Resultado do sync de um item (o que POST /api/pluggy/sync devolve). */
export interface PluggySyncResult {
  ok: boolean;
  accountsUpserted?: number;
  transactionsUpserted?: number;
  cardsUpserted?: number;
  /**
   * Posições de investimento espelhadas no sync: total gravadas
   * (inclui resgatadas) e ativas contáveis. null = não gravado
   * (busca falhou ou tabela ausente) — a UI não finge que veio.
   */
  investments?: { total: number; active: number } | null;
  lastSyncAt?: string;
  /**
   * ISO da última coleta na fonte (§8.16) — de quando o número
   * realmente é; null/ausente = fonte não informou.
   */
  sourceUpdatedAt?: string | null;
  error?: string;
}

/**
 * Sync de um item com retry em falha transitória (§8.16): rede,
 * 408/429/5xx (inclui o 503 de timeout de pool quando o sync
 * concorre com o bootstrap na conexão única) repetem até 3
 * tentativas com backoff (decisão pura em auto-sync.ts). Vale para
 * o auto-sync ao abrir e para os botões manuais — quem chama mantém
 * o estado "sincronizando" durante as repetições. O sync é
 * idempotente (upserts por id), repetir não duplica nada. Falha
 * não-transitória (401/400/404) sobe na hora, com `status` no erro
 * para o shell classificar a tentativa.
 */
export async function syncPluggyItem(itemId: string): Promise<PluggySyncResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await apiFetch<PluggySyncResult>('/api/pluggy/sync', {
        method: 'POST',
        body: JSON.stringify({ itemId }),
      });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const delay = syncRetryDelayMs(status, attempt);
      if (delay === null) throw err;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}
