/**
 * Sync Pluggy → repositório (server-only).
 *
 * A Pluggy é FONTE de sincronização, não provedor de leitura: este módulo
 * puxa contas/transações/faturas da API, mapeia com `src/lib/pluggy/mapper.ts`
 * e persiste no `FinanceRepository` (upsert por id/pluggyId, para não
 * duplicar). Quem lê os dados para o dashboard é o `DbFinanceProvider`
 * (ver `src/lib/pluggy/provider.ts`).
 *
 * O que cada coisa vira (ver `docs/data-model.md`, seção "Fluxo de dados"):
 *   - conta `CREDIT_CARD` → `Card` (closeDay/dueDay da próxima fatura;
 *     `limit`/`gradient` são manuais e nunca são zerados pelo sync) e
 *     também `Account` (saldos reais, incl. cartões).
 *   - conta `BANK`/`INVESTMENT` → `Account` (saldo real).
 *   - transação → `Transaction` com `id` = id da Pluggy (o upsert por id
 *     evita duplicar); `channel: 'cartao'` para cartão, `accountLabel` com
 *     o nome da conta para conta corrente/investimento.
 *   - transações `INSTALLMENT` agrupadas por (cartão, descrição
 *     normalizada, nº total de parcelas) → `Installment` com id estável
 *     `inst:<cardId>:<descrição-normalizada>:<total>`.
 *   - transações `CREDIT` de contas `BANK`, somadas por mês → `Revenue`
 *     (`source: 'Pluggy'`, opção A do modelo). Estornos de cartão (CREDIT
 *     em conta de cartão) NÃO entram aqui.
 *   - ao fim, `PluggyItem.lastSyncAt` é atualizado.
 *
 * O sync nunca apaga edições do usuário: `tx_overrides`, `tx_flags` e
 * `recurrence_rules` são camadas por cima e não são tocadas aqui.
 *
 * Dependência do outro agente (banco): `listAccounts`/`upsertAccount` e
 * `upsertRevenue` já existem na interface `FinanceRepository`
 * (`src/lib/db/repository.ts`); se a implementação devolvida por
 * `getRepository()` ainda não os tiver, o sync falha com erro claro em
 * vez de fingir que sincronizou (ver `requireSyncRepo`).
 */

import 'server-only';
import { listAccounts, listBills, listTransactions } from '@/lib/pluggy/client';
import type { PluggyAccount, PluggyTransaction } from '@/lib/pluggy/client';
import { mapPluggyAccountToCard, mapPluggyBill, mapPluggyTransaction } from '@/lib/pluggy/mapper';
import { getRepository } from '@/lib/db/memory';
import type { FinanceRepository } from '@/lib/db/repository';
import { installmentInMonth } from '@/lib/db/repository';
import { normalizeDescription } from '@/lib/data/recurrence';
import type { Card, Installment, Transaction } from '@/lib/types';

export interface SyncItemResult {
  itemId: string;
  accounts: number;
  cards: number;
  transactions: number;
  installments: number;
  revenues: { month: string; amount: number }[];
  lastSyncAt: Date;
}

export interface SyncAllResult {
  results: (SyncItemResult | { itemId: string; error: string })[];
}

/** Janela do sync: últimos ~6 meses até hoje. */
const SYNC_WINDOW_MONTHS = 6;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function fmtDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

function monthKeyOf(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function dayOf(dateStr: string): number {
  return Number(dateStr.slice(8, 10)) || 1;
}

/** 'YYYY-MM' + n meses (n pode ser negativo). */
function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = (y * 12 + (m - 1)) + n;
  const year = Math.floor(total / 12);
  const mon = total - year * 12 + 1;
  return `${year}-${pad(mon)}`;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const med = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(med * 100) / 100;
}

function isCardAccount(a: PluggyAccount): boolean {
  return a.type === 'CREDIT_CARD' || a.type === 'CREDIT' || a.subtype === 'CREDIT_CARD';
}

function isBankAccount(a: PluggyAccount): boolean {
  return a.type === 'BANK';
}

/**
 * Garante que o repositório em uso já implementa os métodos de contas e
 * receita (outro agente). Sem eles, o sync não tem onde persistir.
 */
function requireSyncRepo(repo: FinanceRepository): FinanceRepository {
  const missing = (['listAccounts', 'upsertAccount', 'upsertRevenue'] as const).filter(
    (m) => typeof (repo as unknown as Record<string, unknown>)[m] !== 'function',
  );
  if (missing.length > 0) {
    throw new Error(
      `Sync Pluggy indisponível: o repositório ainda não implementa ${missing.join(', ')} ` +
        '(falta ligar o banco — ver src/lib/db/repository.ts). Nenhum dado foi sincronizado.',
    );
  }
  return repo;
}

/**
 * Próxima fatura de um cartão: a de menor vencimento a partir de hoje; se
 * todas já venceram, a mais recente. Devolve closeDay/dueDay (0 quando não
 * há fatura nem datas na conta).
 */
async function cardCycleDays(
  account: PluggyAccount,
): Promise<{ closeDay: number; dueDay: number }> {
  let closeDay = 0;
  let dueDay = 0;
  try {
    const bills = await listBills(account.id);
    if (bills.length > 0) {
      const today = fmtDate(new Date());
      const sorted = [...bills].sort((x, y) => (x.dueDate ?? '').localeCompare(y.dueDate ?? ''));
      const next = sorted.find((b) => (b.dueDate ?? '') >= today) ?? sorted[sorted.length - 1];
      const mapped = mapPluggyBill(next);
      closeDay = mapped.closeDay;
      dueDay = mapped.dueDay;
    }
  } catch (err) {
    console.warn(`[pluggy-sync] não foi possível ler as faturas da conta ${account.id}:`, err);
  }
  // Fallback: datas do ciclo atual informadas na própria conta.
  if ((!closeDay || !dueDay) && account.creditData) {
    if (!closeDay && account.creditData.balanceCloseDate) {
      closeDay = dayOf(account.creditData.balanceCloseDate);
    }
    if (!dueDay && account.creditData.balanceDueDate) {
      dueDay = dayOf(account.creditData.balanceDueDate);
    }
  }
  return { closeDay, dueDay };
}

export async function syncItem(itemId: string, userId = 'default'): Promise<SyncItemResult> {
  const repo = requireSyncRepo(getRepository());
  const now = new Date();
  const nowMonth = currentMonthKey();

  // ── 1. Contas → Account (+ Card para cartões) ──────────────────────
  const accounts = await listAccounts(itemId);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const existingCards = new Map((await repo.listCards(userId)).map((c) => [c.id, c]));

  let cardsUpserted = 0;
  for (const account of accounts) {
    await repo.upsertAccount(userId, {
      userId,
      pluggyId: account.id,
      itemId: account.itemId,
      type: account.type,
      subtype: account.subtype,
      name: account.name,
      balance: account.balance ?? 0,
      currencyCode: account.currencyCode ?? 'BRL',
    });

    if (!isCardAccount(account)) continue;

    const base = mapPluggyAccountToCard(account);
    const { closeDay, dueDay } = await cardCycleDays(account);
    const prev = existingCards.get(account.id);
    const card: Card = {
      ...base,
      // A Pluggy não devolve limite/gradiente: cartão novo nasce com os
      // padrões do mapper (limit 0, gradient 'default'); cartão existente
      // mantém os valores manuais — o sync nunca zera o limite editado.
      limit: prev?.limit ?? base.limit,
      gradient: prev?.gradient ?? base.gradient,
      recurringCost: prev?.recurringCost ?? base.recurringCost,
      // Fechamento/vencimento: fatura (ou conta) quando houver; senão o
      // valor já salvo; senão 0 (o usuário edita na página de Cartões).
      closeDay: closeDay || prev?.closeDay || base.closeDay,
      dueDay: dueDay || prev?.dueDay || base.dueDay,
    };
    await repo.upsertCard(userId, card);
    cardsUpserted += 1;
  }

  // ── 2. Transações (últimos ~6 meses) → Transaction ────────────────
  const to = new Date();
  const from = new Date(to);
  from.setMonth(from.getMonth() - SYNC_WINDOW_MONTHS);
  const raw: PluggyTransaction[] = await listTransactions({
    itemId,
    from: fmtDate(from),
    to: fmtDate(to),
  });

  const mapped: Transaction[] = raw.map((t) => {
    const account = accountById.get(t.accountId);
    const isCard = account ? isCardAccount(account) : false;
    const tx = mapPluggyTransaction(t, isCard ? t.accountId : undefined);
    if (isCard) {
      tx.channel = 'cartao';
    } else if (account) {
      tx.accountLabel = account.name;
    }
    return tx;
  });
  const transactionsUpserted = await repo.upsertTransactions(userId, mapped);

  // ── 3. Parcelas: agrupa INSTALLMENT por (cartão, descrição, total) ──
  const groups = new Map<string, PluggyTransaction[]>();
  for (const t of raw) {
    const meta = t.creditCardMetadata;
    const account = accountById.get(t.accountId);
    if (
      meta?.paymentType !== 'INSTALLMENT' ||
      !meta.totalInstallments ||
      meta.totalInstallments <= 1 ||
      !account ||
      !isCardAccount(account)
    ) {
      continue;
    }
    const key = `${t.accountId}|${normalizeDescription(t.description)}|${meta.totalInstallments}`;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }

  let installmentsUpserted = 0;
  for (const [, txs] of groups) {
    const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
    const first = sorted[0];
    const meta = first.creditCardMetadata as NonNullable<PluggyTransaction['creditCardMetadata']>;
    const total = meta.totalInstallments as number;
    const cardId = first.accountId;
    const account = accountById.get(cardId);
    const monthlyAmount = median(sorted.map((t) => Math.abs(t.amount)));
    // Mês da compra: purchaseDate quando houver; senão, o mês da primeira
    // parcela menos (installmentNumber - 1).
    const firstMonth = monthKeyOf(meta.purchaseDate ?? first.date);
    const startMonth = meta.purchaseDate
      ? firstMonth
      : addMonths(firstMonth, -((meta.installmentNumber ?? 1) - 1));
    const def = {
      id: `inst:${cardId}:${normalizeDescription(first.description)}:${total}`,
      name: first.description,
      cardId,
      cardName: account?.name ?? 'Cartão',
      total,
      monthlyAmount,
      startMonth,
      endMonth: addMonths(startMonth, total - 1),
      chargeDay: dayOf(first.date),
    };
    const view = installmentInMonth(def, nowMonth);
    let inst: Installment | null = view;
    if (!inst && startMonth > nowMonth) {
      // Parcela futura (compra recente, primeira cobrança à frente).
      inst = { ...def, current: 1, remainingAmount: Math.round(total * monthlyAmount * 100) / 100 };
    }
    if (!inst) continue; // Parcela encerrada antes do mês atual.
    await repo.upsertInstallment(userId, inst);
    installmentsUpserted += 1;
  }

  // ── 4. Receita: CREDIT de contas BANK, somado por mês ──────────────
  const revenueByMonth = new Map<string, number>();
  for (const t of raw) {
    const account = accountById.get(t.accountId);
    if (t.type !== 'CREDIT' || !account || !isBankAccount(account)) continue;
    const month = monthKeyOf(t.date);
    revenueByMonth.set(month, (revenueByMonth.get(month) ?? 0) + Math.abs(t.amount));
  }
  const revenues: { month: string; amount: number }[] = [];
  for (const [month, amount] of [...revenueByMonth.entries()].sort()) {
    const rounded = Math.round(amount * 100) / 100;
    await repo.upsertRevenue(userId, month, rounded, 'Pluggy');
    revenues.push({ month, amount: rounded });
  }

  // ── 5. Marca a sincronização no item ───────────────────────────────
  const existing = (await repo.listPluggyItems(userId)).find((i) => i.itemId === itemId);
  if (existing) {
    await repo.savePluggyItem({
      id: existing.id,
      userId,
      itemId,
      connectorName: existing.connectorName,
      status: 'ACTIVE',
      lastSyncAt: now,
    });
  } else {
    await repo.savePluggyItem({ id: itemId, userId, itemId, status: 'ACTIVE', lastSyncAt: now });
  }

  return {
    itemId,
    accounts: accounts.length,
    cards: cardsUpserted,
    transactions: transactionsUpserted,
    installments: installmentsUpserted,
    revenues,
    lastSyncAt: now,
  };
}

export async function syncAllItems(userId = 'default'): Promise<SyncAllResult> {
  const repo = getRepository();
  const items = await repo.listPluggyItems(userId);
  const results: SyncAllResult['results'] = [];
  for (const item of items) {
    try {
      results.push(await syncItem(item.itemId, userId));
    } catch (err) {
      // Item 14: o detalhe fica só no log; a resposta leva só o genérico.
      console.error(`[pluggy-sync] item ${item.itemId} falhou:`, err);
      results.push({ itemId: item.itemId, error: 'Falha na sincronização.' });
    }
  }
  return { results };
}
