/**
 * Cliente server-only da API da Pluggy (https://api.pluggy.ai).
 *
 * ⚠️  ESTE ARQUIVO É SOMENTE SERVIDOR. `import 'server-only'` faz o build
 *     quebrar se algum componente de cliente tentar importá-lo — é assim que
 *     garantimos que CLIENT_ID / CLIENT_SECRET nunca vazem para o navegador.
 *
 * Usa o SDK oficial `pluggy-sdk` (0.98.0):
 *   - `new PluggyClient({ clientId, clientSecret })` — o SDK troca as
 *     credenciais por uma apiKey (válida 2h) e a renova sozinho; nada de
 *     apiKey sai daqui.
 *   - `createConnectToken(undefined, { clientUserId })` → `{ accessToken }`
 *     (válido 30 min) — o único token que o frontend pode ver (widget).
 *   - `fetchAccounts(itemId)`, `fetchAllTransactions(accountId, ...)` e
 *     `fetchCreditCardBills(accountId)` para ler os dados do item.
 *
 * Diferenças reais do SDK em relação ao cliente fetch anterior (verificadas
 * nos tipos instalados em `node_modules/pluggy-sdk/dist`):
 *   - `Account.type` no SDK é `'BANK' | 'CREDIT'` (não `'CREDIT_CARD'`) e
 *     o cartão vem em `subtype === 'CREDIT_CARD'`; o `type` local continua
 *     `'CREDIT_CARD'` para cartões (ver `toLocalAccount`).
 *   - Não existe mais `GET /bills` no SDK: faturas são
 *     `fetchCreditCardBills(accountId)` → `CreditCardBills` com `dueDate` e
 *     `billClosingDate` como `Date`.
 *   - `fetchTransactions` (por página) está depreciado no SDK; usamos
 *     `fetchAllTransactions` (cursor) por conta.
 *   - O SDK expõe o creditData completo (creditLimit,
 *     availableCreditLimit, minimumPayment, disaggregatedCreditLimits
 *     com customizedLimitAmount, additionalCards) e o bankData com
 *     transferNumber — validado com a primeira conexão real
 *     (2026-12-11) e mapeado em `src/lib/card-limits.ts`/`banks.ts`.
 *
 * `getApiKey()` (fetch direto em `POST /auth`) foi mantido só para a rota
 * `POST /api/pluggy/auth`, que apenas confirma que as credenciais funcionam
 * e nunca expõe a chave na resposta.
 */

import 'server-only';
import { PluggyClient } from 'pluggy-sdk';
import type {
  Account as SdkAccount,
  CreditCardBills as SdkBill,
  Investment as SdkInvestment,
  Item as SdkItem,
  Transaction as SdkTransaction,
} from 'pluggy-sdk';
import {
  pickMeuPluggyConnectorId,
  validConnectorId,
} from '@/lib/pluggy/connect-config';

const PLUGGY_API = 'https://api.pluggy.ai';

export interface PluggyAccount {
  id: string;
  itemId: string;
  type: string; // BANK | CREDIT_CARD | INVESTMENT ...
  subtype?: string;
  name: string;
  /** Nome da instituição/produto como o banco apresenta (identificação). */
  marketingName?: string;
  number?: string;
  balance?: number;
  currencyCode?: string;
  creditCardMetadata?: { level?: string; brand?: string };
  /** Conta BANK: transferNumber traz o código de compensação (ex.: 260). */
  bankData?: {
    transferNumber?: string | null;
    /**
     * Saldo aplicado automaticamente DENTRO da conta: já está no saldo
     * da própria conta — nunca somado de novo nem virando posição
     * (tarefa 11; ver src/lib/investments.ts).
     */
    automaticallyInvestedBalance?: number | null;
  };
  /**
   * Dados do cartão (rodada 3.7): ciclo, limites e adicionais.
   * `creditLimit` = limite total do banco; o "Limite ajustado"
   * (customizedLimitAmount) e usado/disponível vêm em
   * disaggregatedCreditLimits — consumido+disponível fecham com o
   * ajustado, não com o total (ver src/lib/card-limits.ts).
   */
  creditData?: {
    level?: string | null;
    brand?: string | null;
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
    creditLimit?: number | null;
    availableCreditLimit?: number | null;
    minimumPayment?: number | null;
    isLimitFlexible?: boolean | null;
    status?: string | null;
    disaggregatedCreditLimits?: Array<{
      customizedLimitAmount?: number | null;
      usedAmount?: number | null;
      availableAmount?: number | null;
      limitAmount?: number | null;
    }>;
    additionalCards?: Array<{ number: string }> | null;
  };
}

export interface PluggyCreditCardMetadata {
  installmentNumber?: number;
  totalInstallments?: number;
  totalAmount?: number;
  billId?: string;
  /** 'YYYY-MM' da fatura prevista. */
  billForecastDate?: string;
  paymentType?: 'SINGLE' | 'INSTALLMENT';
  purchaseDate?: string;
  cardNumber?: string;
}

export interface PluggyTransaction {
  id: string;
  accountId: string;
  description: string;
  descriptionRaw?: string | null;
  amount: number;
  currencyCode: string;
  date: string;
  type: 'CREDIT' | 'DEBIT';
  status: 'POSTED' | 'PENDING';
  category?: string;
  categoryId?: string;
  creditCardMetadata?: PluggyCreditCardMetadata;
}

export interface PluggyBill {
  id: string;
  accountId: string;
  totalAmount?: number;
  dueDate?: string;
  closeDate?: string;
  minPayment?: number;
}

/**
 * Posição de investimento no padrão da API (tarefa 11) — os campos que
 * o sync grava. `ratePeriodicity` não está no tipo do SDK instalado,
 * mas vem no payload real (DAILY/YEARLY); lido do objeto cru quando
 * presente, sem inventar quando ausente.
 */
export interface PluggyInvestment {
  id: string;
  itemId: string;
  name: string;
  type: string;
  subtype?: string;
  currencyCode: string;
  balance: number;
  amount?: number;
  amountOriginal?: number;
  amountProfit?: number;
  amountWithdrawal?: number;
  taxes?: number;
  taxes2?: number;
  value?: number;
  quantity?: number;
  rate?: number;
  rateType?: string;
  ratePeriodicity?: string;
  fixedAnnualRate?: number;
  taxExempt?: boolean;
  code?: string;
  isin?: string;
  issuer?: string;
  issuerCNPJ?: string;
  issueDate?: string;
  purchaseDate?: string;
  gracePeriodDate?: string;
  dueDate?: string;
  status?: string;
}

function pluggyEnv(): { clientId: string; clientSecret: string } {
  const clientId = process.env.PLUGGY_CLIENT_ID || '';
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET || '';
  if (!clientId || !clientSecret) {
    throw new Error(
      'Pluggy não configurada: defina PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no .env.local ou na Vercel.',
    );
  }
  return { clientId, clientSecret };
}

/** Cliente do SDK — gerencia a apiKey (2h) internamente. */
function getPluggyClient(): PluggyClient {
  const { clientId, clientSecret } = pluggyEnv();
  return new PluggyClient({ clientId, clientSecret });
}

/** 'YYYY-MM-DD' a partir de um Date ou string ISO do SDK. */
function toISODate(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function toLocalAccount(a: SdkAccount): PluggyAccount {
  return {
    id: a.id,
    itemId: a.itemId,
    // O SDK usa type 'BANK' | 'CREDIT'; o app usa 'CREDIT_CARD' para cartões.
    type: a.subtype === 'CREDIT_CARD' ? 'CREDIT_CARD' : a.type,
    subtype: a.subtype,
    name: a.name,
    marketingName: a.marketingName ?? undefined,
    number: a.number,
    balance: a.balance,
    currencyCode: a.currencyCode,
    creditCardMetadata: a.creditData
      ? { level: a.creditData.level ?? undefined, brand: a.creditData.brand ?? undefined }
      : undefined,
    bankData: a.bankData
      ? {
          transferNumber: a.bankData.transferNumber ?? undefined,
          automaticallyInvestedBalance:
            a.bankData.automaticallyInvestedBalance ?? undefined,
        }
      : undefined,
    creditData: a.creditData
      ? {
          level: a.creditData.level,
          brand: a.creditData.brand,
          balanceCloseDate: toISODate(a.creditData.balanceCloseDate),
          balanceDueDate: toISODate(a.creditData.balanceDueDate),
          creditLimit: a.creditData.creditLimit,
          availableCreditLimit: a.creditData.availableCreditLimit,
          minimumPayment: a.creditData.minimumPayment,
          isLimitFlexible: a.creditData.isLimitFlexible,
          status: a.creditData.status,
          disaggregatedCreditLimits: a.creditData.disaggregatedCreditLimits?.map((l) => ({
            customizedLimitAmount: l.customizedLimitAmount,
            usedAmount: l.usedAmount,
            availableAmount: l.availableAmount,
            limitAmount: l.limitAmount,
          })),
          additionalCards: a.creditData.additionalCards ?? undefined,
        }
      : undefined,
  };
}

function toLocalTransaction(t: SdkTransaction): PluggyTransaction {
  const meta = t.creditCardMetadata;
  return {
    id: t.id,
    accountId: t.accountId,
    description: t.description,
    descriptionRaw: t.descriptionRaw ?? undefined,
    amount: t.amount,
    currencyCode: t.currencyCode,
    date: toISODate(t.date) ?? '',
    type: t.type,
    status: t.status ?? 'POSTED',
    category: t.category ?? undefined,
    categoryId: t.categoryId ?? undefined,
    creditCardMetadata: meta
      ? {
          installmentNumber: meta.installmentNumber,
          totalInstallments: meta.totalInstallments,
          totalAmount: meta.totalAmount,
          billId: meta.billId,
          billForecastDate: meta.billForecastDate,
          paymentType: meta.paymentType,
          purchaseDate: toISODate(meta.purchaseDate),
          cardNumber: meta.cardNumber,
        }
      : undefined,
  };
}

function toLocalBill(b: SdkBill, accountId: string): PluggyBill {
  return {
    id: b.id,
    accountId,
    totalAmount: b.totalAmount,
    dueDate: toISODate(b.dueDate),
    closeDate: toISODate(b.billClosingDate),
    minPayment: b.minimumPaymentAmount ?? undefined,
  };
}

function sdkErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Cache em memória da apiKey (válida 2h — renovamos com 5 min de folga).
// Usado só por POST /api/pluggy/auth; o resto usa o SDK (que tem o próprio cache).
let cachedKey: { apiKey: string; expiresAt: number } | null = null;

export async function getApiKey(): Promise<string> {
  if (cachedKey && cachedKey.expiresAt > Date.now()) return cachedKey.apiKey;
  const { clientId, clientSecret } = pluggyEnv();
  const res = await fetch(`${PLUGGY_API}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Pluggy /auth falhou (${res.status}). Verifique CLIENT_ID/CLIENT_SECRET.`);
  }
  const data = (await res.json()) as { apiKey: string };
  cachedKey = { apiKey: data.apiKey, expiresAt: Date.now() + 115 * 60 * 1000 };
  return data.apiKey;
}

export async function createConnectToken(clientUserId?: string): Promise<{ accessToken: string }> {
  try {
    const client = getPluggyClient();
    // Assinatura real do SDK: createConnectToken(itemId?, options?) — o
    // clientUserId vai dentro de `options` (na raiz do body ele é descartado
    // pela API e nunca chega ao Item; ver docs de webhooks/connect token).
    return await client.createConnectToken(
      undefined,
      clientUserId ? { clientUserId } : undefined,
    );
  } catch (err) {
    throw new Error(`Pluggy /connect_token falhou: ${sdkErrorMessage(err)}`);
  }
}

export async function listAccounts(itemId: string): Promise<PluggyAccount[]> {
  try {
    const client = getPluggyClient();
    const page = await client.fetchAccounts(itemId);
    return page.results.map(toLocalAccount);
  } catch (err) {
    throw new Error(`Pluggy /accounts falhou: ${sdkErrorMessage(err)}`);
  }
}

export async function listTransactions(opts: {
  itemId?: string;
  accountId?: string;
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  pageSize?: number;
}): Promise<PluggyTransaction[]> {
  if (!opts.itemId && !opts.accountId) {
    throw new Error('listTransactions precisa de itemId ou accountId.');
  }
  try {
    const client = getPluggyClient();
    // O SDK lê transações por conta (fetchAllTransactions segue o cursor
    // até o fim); com itemId, listamos as contas e varremos cada uma.
    const accountIds: string[] = opts.accountId
      ? [opts.accountId]
      : (await client.fetchAccounts(opts.itemId as string)).results.map((a) => a.id);
    const all: PluggyTransaction[] = [];
    for (const accountId of accountIds) {
      const txs = await client.fetchAllTransactions(accountId, {
        dateFrom: opts.from,
        dateTo: opts.to,
      });
      for (const t of txs) all.push(toLocalTransaction(t));
    }
    return all;
  } catch (err) {
    throw new Error(`Pluggy /transactions falhou: ${sdkErrorMessage(err)}`);
  }
}

export async function listBills(accountId: string): Promise<PluggyBill[]> {
  try {
    const client = getPluggyClient();
    const all: PluggyBill[] = [];
    let page = 1;
    for (;;) {
      const res = await client.fetchCreditCardBills(accountId, { page, pageSize: 100 });
      all.push(...res.results.map((b) => toLocalBill(b, accountId)));
      if (page >= res.totalPages) break;
      page += 1;
    }
    return all;
  } catch (err) {
    throw new Error(`Pluggy /bills falhou: ${sdkErrorMessage(err)}`);
  }
}

/**
 * Dados resumidos de um Item (para o webhook e para o sync): nome do
 * conector (banco), status atual e a hora da última coleta na fonte
 * (`lastUpdatedAt` — "last connection sync date with the
 * institution" nos tipos do SDK; é de quando o número realmente é,
 * §8.16). Devolve `null` quando o item não existe.
 *
 * NÃO há disparo de atualização aqui de propósito (§8.16): o SDK
 * expõe `updateItem` (PATCH /items/:id), mas a conexão do usuário é
 * o conector MeuPluggy (gratuito) e a doc oficial diz que o item
 * proxy do MeuPluggy não pode ser atualizado manualmente (sem
 * PATCH) — ele reflete o item original, atualizado automaticamente
 * a cada 24h (https://docs.pluggy.ai/pt/docs/connections/item).
 * Quem sincroniza faz GETs do que a fonte já coletou.
 */
export async function fetchItemInfo(itemId: string): Promise<{
  id: string;
  connectorId: number;
  connectorName: string;
  status: SdkItem['status'];
  /** ISO da última coleta na instituição; null = nunca coletou. */
  lastUpdatedAt: string | null;
  /** ISO da próxima auto-sincronização da fonte, quando houver. */
  nextAutoSyncAt: string | null;
} | null> {
  try {
    const client = getPluggyClient();
    const item = await client.fetchItem(itemId);
    return {
      id: item.id,
      connectorId: item.connector.id,
      connectorName: item.connector.name,
      status: item.status,
      lastUpdatedAt: item.lastUpdatedAt ? item.lastUpdatedAt.toISOString() : null,
      nextAutoSyncAt: item.nextAutoSyncAt ? item.nextAutoSyncAt.toISOString() : null,
    };
  } catch (err) {
    if (/404|not found/i.test(sdkErrorMessage(err))) return null;
    throw new Error(`Pluggy /items/${itemId} falhou: ${sdkErrorMessage(err)}`);
  }
}

function toLocalInvestment(inv: SdkInvestment): PluggyInvestment {
  const opt = (n: number | null | undefined): number | undefined =>
    n === null || n === undefined ? undefined : n;
  // ratePeriodicity: fora do tipo do SDK, presente no payload real.
  const raw = inv as unknown as { ratePeriodicity?: string | null };
  return {
    id: inv.id,
    itemId: inv.itemId,
    name: inv.name,
    type: inv.type,
    subtype: inv.subtype ?? undefined,
    currencyCode: inv.currencyCode,
    balance: inv.balance,
    amount: opt(inv.amount),
    amountOriginal: opt(inv.amountOriginal),
    amountProfit: opt(inv.amountProfit),
    amountWithdrawal: opt(inv.amountWithdrawal),
    taxes: opt(inv.taxes),
    taxes2: opt(inv.taxes2),
    value: opt(inv.value),
    quantity: opt(inv.quantity),
    rate: opt(inv.rate),
    rateType: inv.rateType ?? undefined,
    ratePeriodicity: raw.ratePeriodicity ?? undefined,
    fixedAnnualRate: opt(inv.fixedAnnualRate),
    taxExempt: inv.taxExempt ?? undefined,
    code: inv.code ?? undefined,
    isin: inv.isin ?? undefined,
    issuer: inv.issuer ?? undefined,
    issuerCNPJ: inv.issuerCNPJ ?? undefined,
    issueDate: toISODate(inv.issueDate),
    purchaseDate: toISODate(inv.purchaseDate),
    gracePeriodDate: toISODate(inv.gracePeriodDate),
    dueDate: toISODate(inv.dueDate),
    status: inv.status ?? undefined,
  };
}

/**
 * Todas as posições de investimento do item (tarefa 11), seguindo a
 * paginação. Inclui resgatadas/zeradas: quem filtra para a tela é a
 * leitura (só ACTIVE com saldo); o sync espelha o que o banco lista.
 */
export async function listInvestments(itemId: string): Promise<PluggyInvestment[]> {
  try {
    const client = getPluggyClient();
    const all: PluggyInvestment[] = [];
    let page = 1;
    for (;;) {
      const res = await client.fetchInvestments(itemId, undefined, {
        page,
        pageSize: 500,
      });
      all.push(...res.results.map(toLocalInvestment));
      if (page >= res.totalPages) break;
      page += 1;
    }
    return all;
  } catch (err) {
    throw new Error(`Pluggy /investments falhou: ${sdkErrorMessage(err)}`);
  }
}

// Cache do id do conector MeuPluggy (tarefa 10): id de conector não
// muda; só sucesso entra no cache (falha tenta de novo na próxima).
let meuPluggyConnectorCache: number | null = null;

/**
 * Id do conector MeuPluggy para pré-selecionar no widget e pular a
 * lista de instituições (tarefa 10). Fonte, nesta ordem:
 * 1. `PLUGGY_MEU_CONNECTOR_ID` no ambiente, se definido (configurável);
 * 2. descoberta na API: `fetchConnectors({ name: 'MeuPluggy' })` e
 *    casamento de nome exato fora de sandbox (connect-config.ts) —
 *    nenhum número chutado no código.
 * Sem correspondência ou com erro de API, devolve undefined e o
 * widget abre na seleção normal (como antes) — nunca pré-seleção falsa.
 */
export async function fetchMeuPluggyConnectorId(): Promise<number | undefined> {
  const fromEnv = validConnectorId(process.env.PLUGGY_MEU_CONNECTOR_ID);
  if (fromEnv !== undefined) return fromEnv;
  if (meuPluggyConnectorCache !== null) return meuPluggyConnectorCache;
  try {
    const client = getPluggyClient();
    const page = await client.fetchConnectors({ name: 'MeuPluggy', countries: ['BR'] });
    const id = pickMeuPluggyConnectorId(page.results);
    if (id !== null) meuPluggyConnectorCache = id;
    return id ?? undefined;
  } catch (err) {
    console.warn('[pluggy] não foi possível descobrir o conector MeuPluggy:', err);
    return undefined;
  }
}
