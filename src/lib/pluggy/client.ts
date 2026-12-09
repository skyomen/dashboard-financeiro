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
 *   - O SDK expõe `creditData.creditLimit` (limite máximo do cartão) — o
 *     mapper continua com `limit: 0` por decisão do projeto (ver
 *     `src/lib/pluggy/mapper.ts`); o valor fica disponível em
 *     `PluggyAccount.creditData.creditLimit` para uso futuro, após validar
 *     com conectores reais se ele vem preenchido.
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
  Item as SdkItem,
  Transaction as SdkTransaction,
} from 'pluggy-sdk';

const PLUGGY_API = 'https://api.pluggy.ai';

export interface PluggyAccount {
  id: string;
  itemId: string;
  type: string; // BANK | CREDIT_CARD | INVESTMENT ...
  subtype?: string;
  name: string;
  number?: string;
  balance?: number;
  currencyCode?: string;
  creditCardMetadata?: { level?: string; brand?: string };
  /**
   * Datas do ciclo atual vindas da conta (fallback quando não há faturas
   * em `GET /bills`): `balanceCloseDate` = fechamento, `balanceDueDate` =
   * vencimento. `creditLimit` é o limite máximo, quando informado.
   */
  creditData?: {
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
    creditLimit?: number | null;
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
    number: a.number,
    balance: a.balance,
    currencyCode: a.currencyCode,
    creditCardMetadata: a.creditData
      ? { level: a.creditData.level ?? undefined, brand: a.creditData.brand ?? undefined }
      : undefined,
    creditData: a.creditData
      ? {
          balanceCloseDate: toISODate(a.creditData.balanceCloseDate),
          balanceDueDate: toISODate(a.creditData.balanceDueDate),
          creditLimit: a.creditData.creditLimit,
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
 * conector (banco) e status atual. Devolve `null` quando o item não existe.
 */
export async function fetchItemInfo(itemId: string): Promise<{
  id: string;
  connectorId: number;
  connectorName: string;
  status: SdkItem['status'];
} | null> {
  try {
    const client = getPluggyClient();
    const item = await client.fetchItem(itemId);
    return {
      id: item.id,
      connectorId: item.connector.id,
      connectorName: item.connector.name,
      status: item.status,
    };
  } catch (err) {
    if (/404|not found/i.test(sdkErrorMessage(err))) return null;
    throw new Error(`Pluggy /items/${itemId} falhou: ${sdkErrorMessage(err)}`);
  }
}
