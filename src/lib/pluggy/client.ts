/**
 * Cliente server-only da API da Pluggy (https://api.pluggy.ai).
 *
 * ⚠️  ESTE ARQUIVO É SOMENTE SERVIDOR. `import 'server-only'` faz o build
 *     quebrar se algum componente de cliente tentar importá-lo — é assim que
 *     garantimos que CLIENT_ID / CLIENT_SECRET nunca vazem para o navegador.
 *
 * Fluxo (docs oficiais — https://mcp.pluggy.ai/en/docs/quickstart):
 *   1. POST /auth com CLIENT_ID + CLIENT_SECRET → apiKey (válida 2h).
 *   2. POST /connect_token com a apiKey → accessToken (válido 30 min),
 *      que é o único token que o frontend pode ver (para o widget).
 *   3. O widget cria o Item (conexão com o banco) e devolve o itemId.
 *   4. O servidor lê os dados com a apiKey: /accounts, /transactions, /bills.
 *
 * TODO (próxima IA): persistir os itemIds no banco (ver prisma/schema.prisma,
 * modelo PluggyItem) e agendar sincronização periódica + webhooks.
 */

import 'server-only';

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

// Cache em memória da apiKey (válida 2h — renovamos com 5 min de folga).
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
  const apiKey = await getApiKey();
  const res = await fetch(`${PLUGGY_API}/connect_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ options: clientUserId ? { clientUserId } : undefined }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Pluggy /connect_token falhou (${res.status}).`);
  return (await res.json()) as { accessToken: string };
}

export async function listAccounts(itemId: string): Promise<PluggyAccount[]> {
  const apiKey = await getApiKey();
  const res = await fetch(`${PLUGGY_API}/accounts?itemId=${encodeURIComponent(itemId)}`, {
    headers: { 'X-API-KEY': apiKey },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Pluggy /accounts falhou (${res.status}).`);
  const data = (await res.json()) as { results: PluggyAccount[] };
  return data.results;
}

export async function listTransactions(opts: {
  itemId?: string;
  accountId?: string;
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  pageSize?: number;
}): Promise<PluggyTransaction[]> {
  const apiKey = await getApiKey();
  const params = new URLSearchParams();
  if (opts.itemId) params.set('itemId', opts.itemId);
  if (opts.accountId) params.set('accountId', opts.accountId);
  if (opts.from) params.set('from', opts.from);
  if (opts.to) params.set('to', opts.to);
  const pageSize = opts.pageSize ?? 100;

  // Paginação: a Pluggy devolve `page`/`totalPages`.
  const all: PluggyTransaction[] = [];
  let page = 1;
  for (;;) {
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    const res = await fetch(`${PLUGGY_API}/transactions?${params.toString()}`, {
      headers: { 'X-API-KEY': apiKey },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Pluggy /transactions falhou (${res.status}).`);
    const data = (await res.json()) as { results: PluggyTransaction[]; totalPages?: number };
    all.push(...data.results);
    if (!data.totalPages || page >= data.totalPages) break;
    page += 1;
  }
  return all;
}

export async function listBills(accountId: string): Promise<PluggyBill[]> {
  const apiKey = await getApiKey();
  const res = await fetch(`${PLUGGY_API}/bills?accountId=${encodeURIComponent(accountId)}`, {
    headers: { 'X-API-KEY': apiKey },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Pluggy /bills falhou (${res.status}).`);
  const data = (await res.json()) as { results: PluggyBill[] };
  return data.results;
}
