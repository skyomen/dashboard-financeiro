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
 *   - conta `CREDIT_CARD` → `Card` conectado (rodada 3.7): banco
 *     identificado (cor/logo), limites total/ajustado/consumido/
 *     disponível e ciclo derivado das faturas — tudo do banco, sem
 *     edição manual; o sync só preserva valor salvo quando o banco
 *     silencia. Também vira `Account` (saldos reais, incl. cartões).
 *   - conta `BANK`/`INVESTMENT` → `Account` (saldo real). O
 *     automaticallyInvestedBalance da conta bancária já está no saldo
 *     dela — nunca somado de novo (tarefa 11).
 *   - posições de investimento do item → `investment_positions`
 *     (espelho fiel, inclusive resgatadas/zeradas; a leitura filtra
 *     ACTIVE com saldo). Falha ao buscar posições não derruba o sync
 *     de contas/transações nem apaga o espelho anterior.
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
 * Sem disparo de atualização na fonte (§8.16): só GETs. A conexão é
 * o conector MeuPluggy (gratuito); pela doc oficial, o item proxy
 * não pode ser atualizado manualmente (sem PATCH/updateItem) e
 * reflete o item original, coletado automaticamente a cada 24h.
 * O resultado carrega `sourceUpdatedAt` (hora da coleta na fonte)
 * para a tela rotular de quando o número é, sem fingir frescor.
 *
 * Dependência do outro agente (banco): `listAccounts`/`upsertAccount` e
 * `upsertRevenue` já existem na interface `FinanceRepository`
 * (`src/lib/db/repository.ts`); se a implementação devolvida por
 * `getRepository()` ainda não os tiver, o sync falha com erro claro em
 * vez de fingir que sincronizou (ver `requireSyncRepo`).
 */

import 'server-only';
import {
  fetchItemInfo,
  listAccounts,
  listBills,
  listInvestments,
  listTransactions,
} from '@/lib/pluggy/client';
import type { PluggyAccount, PluggyTransaction } from '@/lib/pluggy/client';
import {
  mapPluggyAccountToCard,
  mapPluggyInvestment,
  mapPluggyTransaction,
} from '@/lib/pluggy/mapper';
import { isCountablePosition } from '@/lib/investments';
import {
  bankCodeFromTransferNumber,
  identifyBank,
  type BankIdentity,
} from '@/lib/banks';
import {
  creditDataInformedLimits,
  deriveCycleDays,
  mergeSyncedCardLimits,
  type DerivedCycle,
} from '@/lib/card-limits';
import { getRepository } from '@/lib/db/memory';
import type { FinanceRepository } from '@/lib/db/repository';
import { installmentInMonth } from '@/lib/db/repository';
import { normalizeDescription } from '@/lib/data/recurrence';
import type { Card, Installment, Transaction } from '@/lib/types';

export interface SyncItemResult {
  itemId: string;
  accounts: number;
  cards: number;
  /**
   * Posições de investimento espelhadas: `total` gravadas (inclui
   * resgatadas/zeradas), `active` contáveis (ACTIVE com saldo > 0).
   * null = não gravado (busca falhou ou tabela ainda não migrada) —
   * o espelho anterior, se houver, continua valendo.
   */
  investments: { total: number; active: number } | null;
  transactions: number;
  installments: number;
  revenues: { month: string; amount: number }[];
  lastSyncAt: Date;
  /**
   * ISO da última coleta NA FONTE (item.lastUpdatedAt, §8.16): de
   * quando o número realmente é. No MeuPluggy a fonte coleta 1×/24h
   * e o item proxy não aceita atualização manual (sem PATCH — doc
   * oficial em src/lib/pluggy/client.ts), então copiar agora não
   * torna o dado de agora; a tela rotula com esta hora. null = a
   * fonte não informou / leitura do item falhou (sync segue).
   */
  sourceUpdatedAt: string | null;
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
 * Ciclo do cartão derivado da conexão (tarefa 4): faturas (moda dos
 * dias) → balanceCloseDate/balanceDueDate da conta → padrão das
 * transações (segunda passada no sync, quando já temos os lançamentos).
 * balanceCloseDate pode vir null (Nubank real) — aí quem resolve é a
 * fatura ou o padrão; se nada resolver, closeDay fica 0/known=false e
 * a UI diz "fechamento não informado pelo banco", sem campo editável.
 */
async function cardCycleDays(account: PluggyAccount): Promise<DerivedCycle> {
  let bills: { dueDate?: string; closeDate?: string }[] = [];
  try {
    bills = await listBills(account.id);
  } catch (err) {
    console.warn(`[pluggy-sync] não foi possível ler as faturas da conta ${account.id}:`, err);
  }
  return deriveCycleDays({
    bills,
    balanceCloseDate: account.creditData?.balanceCloseDate,
    balanceDueDate: account.creditData?.balanceDueDate,
  });
}

export async function syncItem(itemId: string, userId = 'default'): Promise<SyncItemResult> {
  const repo = requireSyncRepo(getRepository());
  const now = new Date();
  const nowMonth = currentMonthKey();

  // ── 1. Contas → Account (+ Card para cartões) ──────────────────────
  // Item lido junto (GET sem banco, best-effort): dá a hora da coleta
  // na fonte (sourceUpdatedAt, §8.16) e o nome do conector como
  // último recurso de identificação do banco. Falhar aqui não
  // derruba o sync — só o rótulo fica sem a hora da fonte.
  const [accounts, itemInfo] = await Promise.all([
    listAccounts(itemId),
    fetchItemInfo(itemId).catch((err) => {
      console.warn(`[pluggy-sync] não foi possível ler o item ${itemId}:`, err);
      return null;
    }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const existingCards = new Map((await repo.listCards(userId)).map((c) => [c.id, c]));

  // Banco do item (tarefa 5): a conta bancária traz código/instituição;
  // a de cartão, não — ela herda a identificação do item. O nome do
  // conector é o último recurso (uma chamada a mais por sync, só
  // quando as contas não identificam o banco).
  let itemBank: BankIdentity | null = null;
  for (const a of accounts) {
    itemBank =
      identifyBank({
        transferNumber: a.bankData?.transferNumber,
        institutionName: a.marketingName ?? a.name,
        cardName: a.name,
      }) ?? itemBank;
    if (itemBank && a.bankData?.transferNumber) break;
  }
  if (!itemBank && itemInfo) {
    itemBank = identifyBank({ connectorName: itemInfo.connectorName });
  }

  // Cartões cujo fechamento ainda não foi derivado (segunda passada
  // com o padrão das transações, depois de buscá-las).
  const pendingClose: { card: Card; account: PluggyAccount }[] = [];

  let cardsUpserted = 0;
  for (const account of accounts) {
    const accountBank =
      identifyBank({
        transferNumber: account.bankData?.transferNumber,
        institutionName: account.marketingName ?? account.name,
        cardName: account.name,
      }) ?? itemBank;
    await repo.upsertAccount(userId, {
      userId,
      pluggyId: account.id,
      itemId: account.itemId,
      type: account.type,
      subtype: account.subtype,
      name: account.name,
      balance: account.balance ?? 0,
      currencyCode: account.currencyCode ?? 'BRL',
      bankKey: accountBank?.key,
      bankName: accountBank?.name,
      bankCode: bankCodeFromTransferNumber(account.bankData?.transferNumber) ?? undefined,
    });

    if (!isCardAccount(account)) continue;

    const base = mapPluggyAccountToCard(account, itemBank);
    const cycle = await cardCycleDays(account);
    const prev = existingCards.get(account.id);
    // Limites vêm do banco (tarefas 4–5; rodada 3.9 tarefa 2): payload
    // com limites grava total/ajustado/consumido/disponível/mínimo/
    // adicionais como vieram (ajustado que sumiu some de verdade);
    // payload sem limites preserva tudo o que já estava gravado —
    // nunca zera consumido/disponível nem apaga mínimo/adicionais.
    // É este sync que popula as colunas da migração do cartão
    // conectado num cartão gravado antes dela, sem reconectar.
    const limits = mergeSyncedCardLimits(
      base,
      prev,
      creditDataInformedLimits(account.creditData),
    );
    const card: Card = {
      ...base,
      ...limits,
      gradient:
        base.gradient !== 'default' ? base.gradient : prev?.gradient ?? base.gradient,
      bankKey: base.bankKey ?? prev?.bankKey,
      bankName: base.bankName ?? prev?.bankName,
      recurringCost: prev?.recurringCost ?? base.recurringCost,
      // Fechamento/vencimento derivados da conexão; o já salvo só
      // entra se a derivação de hoje não trouxer o dia (e ele era
      // conhecido). Nada aqui é editável na UI do cartão conectado.
      closeDay: cycle.closeDay || (prev?.closeDayKnown ? prev.closeDay : 0),
      dueDay: cycle.dueDay || prev?.dueDay || 0,
      closeDayKnown: cycle.closeKnown || Boolean(prev?.closeDayKnown && prev?.closeDay),
    };
    await repo.upsertCard(userId, card);
    cardsUpserted += 1;
    if (!card.closeDayKnown) pendingClose.push({ card, account });
  }

  // ── 1b. Posições de investimento do item (tarefa 11) ─────────────
  // Espelho fiel na tabela investment_positions. Buscar/gravar pode
  // falhar sem derrubar o resto: conector sem produto de investimentos
  // ou tabela ainda não migrada não pode travar contas/transações —
  // o resultado diz null e o espelho anterior continua valendo.
  let investments: SyncItemResult['investments'] = null;
  try {
    const rawPositions = await listInvestments(itemId);
    const mappedPositions = rawPositions.map((inv) =>
      mapPluggyInvestment({ ...inv, itemId: inv.itemId || itemId }, userId),
    );
    const written = await repo.replaceInvestmentPositions(
      userId,
      itemId,
      mappedPositions,
    );
    if (written !== null) {
      investments = {
        total: written,
        active: mappedPositions.filter(isCountablePosition).length,
      };
    } else {
      console.warn(
        `[pluggy-sync] posições do item ${itemId} não gravadas: tabela investment_positions ainda não migrada.`,
      );
    }
  } catch (err) {
    console.warn(
      `[pluggy-sync] não foi possível sincronizar investimentos do item ${itemId}:`,
      err,
    );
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

  // Fechamento pelo padrão das transações (fronteira entre meses de
  // fatura prevista) quando fatura/conta não informaram o dia.
  for (const { card, account } of pendingClose) {
    const cycle = deriveCycleDays({
      balanceCloseDate: account.creditData?.balanceCloseDate,
      balanceDueDate: account.creditData?.balanceDueDate,
      transactions: raw
        .filter((t) => t.accountId === account.id)
        .map((t) => ({ date: t.date, billForecastDate: t.creditCardMetadata?.billForecastDate })),
    });
    if (cycle.closeKnown) {
      await repo.upsertCard(userId, {
        ...card,
        closeDay: cycle.closeDay,
        closeDayKnown: true,
        dueDay: card.dueDay || cycle.dueDay,
      });
    }
  }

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
    investments,
    transactions: transactionsUpserted,
    installments: installmentsUpserted,
    revenues,
    lastSyncAt: now,
    sourceUpdatedAt: itemInfo?.lastUpdatedAt ?? null,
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
