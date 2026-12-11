/**
 * Implementação Prisma (Postgres/Supabase) do repositório.
 *
 * Usada quando `DATABASE_URL` está definida (ver `getRepository()` em
 * src/lib/db/memory.ts). Sem `DATABASE_URL`, o app usa o MemoryRepository.
 *
 * Conversões: `Decimal` ↔ `number` (reais) e `DateTime` ↔ `'YYYY-MM-DD'`
 * (a data da transação é gravada como meia-noite UTC, para o dia não
 * mudar com o fuso horário do servidor).
 *
 * O app é de usuário único: `ensureDefaultUser()` cria (upsert) o usuário
 * `id = 'default'`, `email = 'local@dashboard'` na primeira operação do
 * processo, para as chaves estrangeiras existirem. Nenhum outro usuário
 * é criado aqui.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import type {
  Account as PrismaAccount,
  Card as PrismaCard,
  Category as PrismaCategory,
  FixedBill as PrismaFixedBill,
  Installment as PrismaInstallment,
  PluggyItem as PrismaPluggyItem,
  Revenue as PrismaRevenue,
  TxOverride as PrismaTxOverride,
  Transaction as PrismaTransaction,
} from '@prisma/client';
import type {
  AccountRecord,
  CategoryGoalRecord,
  CategoryRecord,
  FinanceRepository,
  LoginUserRecord,
  PhysicalAssetRecord,
  PluggyItemRecord,
  ProfilePatch,
  ProfileRecord,
  RecurrenceRule,
  RevenueRecord,
  TxFlag,
} from '@/lib/db/repository';
import { installmentInMonth } from '@/lib/db/repository';
import { fullName, normalizeEmail, normalizeName } from '@/lib/auth/password';
import type { Card, FixedBill, Installment, Transaction } from '@/lib/types';

/** Usuário único do app (ver docs/data-model.md). */
export const DEFAULT_USER_ID = 'default';
const DEFAULT_USER_EMAIL = 'local@dashboard';

/**
 * Parâmetros do pool quando a conexão passa pelo PgBouncer (Transaction
 * pooler do Supabase, porta 6543 + `pgbouncer=true`).
 *
 * CAUSA RAIZ do banner "Não consegui carregar seus dados" no primeiro
 * acesso do usuário (2026-12-11 ~07:38): a role `dashboard_app` tem
 * CONNECTION LIMIT 10 e a DATABASE_URL não trazia `connection_limit` —
 * cada instância de função no Vercel abria o pool padrão do Prisma
 * (nº de CPUs × 2 + 1 conexões). A Home dispara 7 requisições de API em
 * paralelo (dashboard, transactions, accounts, physical-assets,
 * pluggy/items, fixed-bills, category-goals), cada uma podendo cair
 * numa instância própria: o burst estourava o limite da role
 * (P2037 "too many connections for role dashboard_app", seguido de
 * P1017 "Server has closed the connection") e TODAS as rotas de leitura
 * falhavam juntas. Login/setup funcionavam porque são pedidos únicos e
 * sequenciais. Não era a migração de auth nem dado vazio.
 *
 * Correção (recomendação oficial do Prisma para serverless + PgBouncer
 * em modo transaction): `connection_limit=1` por instância — o
 * PgBouncer multiplexa; 7 pedidos em paralelo usam no máximo 7
 * conexões do servidor, abaixo do limite 10 da role. `pool_timeout=20`
 * dá folga para as consultas de um mesmo pedido enfileirarem na única
 * conexão (o padrão de 10s pode estourar no /api/dashboard, que faz
 * dezenas de consultas). Os parâmetros são anexados aqui, no código,
 * para a DATABASE_URL do ambiente continuar sendo só a credencial —
 * e só quando `pgbouncer=true` está presente (conexão direta não muda).
 */
function withPoolParams(url: string): string {
  if (!url.includes('pgbouncer=true')) return url;
  let out = url;
  if (!out.includes('connection_limit=')) out += '&connection_limit=1';
  if (!out.includes('pool_timeout=')) out += '&pool_timeout=20';
  return out;
}

/** Códigos transitórios do pooler: vale tentar de novo (só leitura). */
const TRANSIENT_CODES = new Set(['P1017', 'P2037', 'P2024']);
const READ_OPERATIONS = new Set([
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);

function isTransientPoolError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && TRANSIENT_CODES.has(code);
}

/**
 * Cliente Prisma com retry curto nas LEITURAS quando o pooler derruba ou
 * recusa a conexão (P1017/P2037/P2024): são falhas transitórias de
 * infraestrutura e leitura é idempotente. Escritas NÃO são repetidas —
 * se a conexão cair no meio de uma escrita, repetir poderia duplicar
 * (ex.: create de bem físico); a escrita falha com erro amigável e o
 * usuário tenta de novo.
 */
function buildClient() {
  const url = process.env.DATABASE_URL;
  const base = new PrismaClient(
    url ? { datasources: { db: { url: withPoolParams(url) } } } : undefined,
  );
  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (!READ_OPERATIONS.has(operation)) return query(args);
          let lastErr: unknown;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              return await query(args);
            } catch (err) {
              lastErr = err;
              if (!isTransientPoolError(err) || attempt === 2) throw err;
              await new Promise((r) =>
                setTimeout(r, 200 * (attempt + 1) + Math.random() * 200),
              );
            }
          }
          throw lastErr;
        },
      },
    },
  });
}

export type DbClient = ReturnType<typeof buildClient>;

/** Singleton do PrismaClient (padrão recomendado para Next.js). */
const globalForPrisma = globalThis as unknown as { prisma?: DbClient };
export const prisma: DbClient = globalForPrisma.prisma ?? buildClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

// ── Conversões ───────────────────────────────────────────────────────────

const dec = (n: number): Prisma.Decimal => new Prisma.Decimal(n);
const num = (d: Prisma.Decimal): number => d.toNumber();

/** 'YYYY-MM-DD' → meia-noite UTC (o dia gravado é o dia informado). */
function toDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/** DateTime → 'YYYY-MM-DD' (data em UTC, igual à gravada). */
function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Primeiro dia do mês e primeiro dia do mês seguinte, em UTC. */
function monthRange(month: string): { gte: Date; lt: Date } {
  const [y, m] = month.split('-').map(Number);
  return {
    gte: new Date(Date.UTC(y, m - 1, 1)),
    lt: new Date(Date.UTC(y, m, 1)),
  };
}

function toCard(row: PrismaCard): Card {
  return {
    id: row.id,
    name: row.name,
    variant: row.variant,
    last4: row.last4,
    gradient: row.gradient as Card['gradient'],
    limit: num(row.limit),
    closeDay: row.closeDay,
    dueDay: row.dueDay,
    recurringCost: num(row.recurringCost),
  };
}

function toTransaction(row: PrismaTransaction): Transaction {
  return {
    id: row.id,
    cardId: row.cardId ?? undefined,
    description: row.description,
    category: row.category,
    amount: num(row.amount),
    date: toISODate(row.date),
    type: row.type as Transaction['type'],
    status: row.status as Transaction['status'],
    installmentNumber: row.installmentNumber ?? undefined,
    totalInstallments: row.totalInstallments ?? undefined,
    billForecast: row.billForecast ?? undefined,
    paymentType: row.paymentType as Transaction['paymentType'],
    channel: row.channel as Transaction['channel'],
    accountLabel: row.accountLabel ?? undefined,
    isRecurring: row.isRecurring,
    isFixed: row.isFixed,
    recurrenceSource: row.recurrenceSource as Transaction['recurrenceSource'],
  };
}

/** Override (TxOverride) é a versão editada completa de uma transação. */
function toTransactionOverride(row: PrismaTxOverride): Transaction {
  return {
    id: row.txId,
    cardId: row.cardId ?? undefined,
    description: row.description,
    category: row.category,
    amount: num(row.amount),
    date: toISODate(row.date),
    type: row.type as Transaction['type'],
    status: row.status as Transaction['status'],
    installmentNumber: row.installmentNumber ?? undefined,
    totalInstallments: row.totalInstallments ?? undefined,
    billForecast: row.billForecast ?? undefined,
    paymentType: row.paymentType as Transaction['paymentType'],
    channel: row.channel as Transaction['channel'],
    accountLabel: row.accountLabel ?? undefined,
    isRecurring: row.isRecurring,
    isFixed: row.isFixed,
  };
}

function toFixedBill(row: PrismaFixedBill, paid: boolean): FixedBill {
  return {
    id: row.id,
    name: row.name,
    detail: row.detail ?? '',
    day: row.day,
    amount: num(row.amount),
    paid,
    paymentMethod: row.paymentMethod as FixedBill['paymentMethod'],
    cardId: row.cardId ?? undefined,
    isFixed: row.isFixed,
    isRecurring: row.isRecurring,
    source: 'manual',
  };
}

function toAccount(row: PrismaAccount): AccountRecord {
  return {
    id: row.id,
    userId: row.userId,
    pluggyId: row.pluggyId ?? '',
    itemId: row.itemId ?? undefined,
    type: row.type,
    subtype: row.subtype ?? undefined,
    name: row.name,
    balance: num(row.balance),
    currencyCode: row.currencyCode,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toPluggyItem(row: PrismaPluggyItem): PluggyItemRecord {
  return {
    id: row.id,
    userId: row.userId,
    itemId: row.itemId,
    connectorName: row.connectorName ?? undefined,
    status: row.status,
    lastSyncAt: row.lastSyncAt ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRevenue(row: PrismaRevenue): RevenueRecord {
  return {
    id: row.id,
    userId: row.userId,
    month: row.month,
    amount: num(row.amount),
    source: row.source ?? undefined,
  };
}

function toCategory(row: PrismaCategory): CategoryRecord {
  return { id: row.id, userId: row.userId, name: row.name, color: row.color };
}

function toCategoryGoal(row: {
  id: string;
  userId: string;
  category: string;
  targetAmount: Prisma.Decimal;
}): CategoryGoalRecord {
  return {
    id: row.id,
    userId: row.userId,
    category: row.category,
    targetAmount: num(row.targetAmount),
  };
}

function toPhysicalAsset(row: {
  id: string;
  userId: string;
  name: string;
  type: string;
  value: Prisma.Decimal;
}): PhysicalAssetRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    type: row.type,
    value: num(row.value),
  };
}

export class PrismaFinanceRepository implements FinanceRepository {
  private db: DbClient;
  /** Promessa única da criação do usuário default (recriada se falhar). */
  private userPromise: Promise<void> | null = null;

  constructor(client: DbClient = prisma) {
    this.db = client;
  }

  /** Garante o usuário único antes de qualquer operação com FK. */
  async ensureDefaultUser(): Promise<void> {
    if (!this.userPromise) {
      this.userPromise = this.db.user
        .upsert({
          where: { id: DEFAULT_USER_ID },
          update: {},
          create: { id: DEFAULT_USER_ID, email: DEFAULT_USER_EMAIL },
        })
        .then(() => undefined)
        .catch((err: unknown) => {
          this.userPromise = null;
          throw err;
        });
    }
    return this.userPromise;
  }

  // ── Cartões ────────────────────────────────────────────────────────────

  async listCards(userId: string): Promise<Card[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.card.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toCard);
  }

  async upsertCard(userId: string, card: Card): Promise<Card> {
    await this.ensureDefaultUser();
    const data = {
      userId,
      name: card.name,
      variant: card.variant,
      last4: card.last4,
      gradient: card.gradient,
      limit: dec(card.limit),
      closeDay: card.closeDay,
      dueDay: card.dueDay,
      recurringCost: dec(card.recurringCost),
    };
    const row = await this.db.card.upsert({
      where: { id: card.id },
      update: data,
      create: { id: card.id, ...data },
    });
    return toCard(row);
  }

  // ── Transações ─────────────────────────────────────────────────────────

  async listTransactions(userId: string, month: string): Promise<Transaction[]> {
    await this.ensureDefaultUser();
    const { gte, lt } = monthRange(month);
    const rows = await this.db.transaction.findMany({
      where: { userId, date: { gte, lt } },
      orderBy: { date: 'desc' },
    });
    return rows.map(toTransaction);
  }

  async getTransactionById(userId: string, id: string): Promise<Transaction | null> {
    await this.ensureDefaultUser();
    const row = await this.db.transaction.findFirst({ where: { userId, id } });
    return row ? toTransaction(row) : null;
  }

  async upsertTransactions(userId: string, txs: Transaction[]): Promise<number> {
    await this.ensureDefaultUser();
    if (txs.length === 0) return 0;
    await this.db.$transaction(
      txs.map((tx) => {
        const data = {
          userId,
          cardId: tx.cardId ?? null,
          description: tx.description,
          category: tx.category,
          amount: dec(tx.amount),
          date: toDate(tx.date),
          type: tx.type,
          status: tx.status,
          installmentNumber: tx.installmentNumber ?? null,
          totalInstallments: tx.totalInstallments ?? null,
          billForecast: tx.billForecast ?? null,
          paymentType: tx.paymentType ?? null,
          channel: tx.channel ?? null,
          accountLabel: tx.accountLabel ?? null,
          isRecurring: tx.isRecurring ?? false,
          isFixed: tx.isFixed ?? false,
          recurrenceSource: tx.recurrenceSource ?? null,
        };
        return this.db.transaction.upsert({
          where: { id: tx.id },
          update: data,
          create: { id: tx.id, ...data },
        });
      }),
    );
    return txs.length;
  }

  async listTxOverrides(userId: string): Promise<Transaction[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.txOverride.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(toTransactionOverride);
  }

  async saveTxOverride(userId: string, tx: Transaction): Promise<Transaction> {
    await this.ensureDefaultUser();
    const data = {
      userId,
      description: tx.description,
      category: tx.category,
      amount: dec(tx.amount),
      date: toDate(tx.date),
      type: tx.type,
      status: tx.status,
      cardId: tx.cardId ?? null,
      channel: tx.channel ?? null,
      accountLabel: tx.accountLabel ?? null,
      isRecurring: tx.isRecurring ?? false,
      isFixed: tx.isFixed ?? false,
      installmentNumber: tx.installmentNumber ?? null,
      totalInstallments: tx.totalInstallments ?? null,
      billForecast: tx.billForecast ?? null,
      paymentType: tx.paymentType ?? null,
    };
    const row = await this.db.txOverride.upsert({
      where: { txId: tx.id },
      update: data,
      create: { txId: tx.id, ...data },
    });
    return toTransactionOverride(row);
  }

  // ── Parcelas ───────────────────────────────────────────────────────────

  async listInstallments(userId: string, month: string): Promise<Installment[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.installment.findMany({
      where: { userId, startMonth: { lte: month }, endMonth: { gte: month } },
      include: { card: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    const out: Installment[] = [];
    for (const row of rows) {
      const view = installmentInMonth(
        {
          id: row.id,
          name: row.name,
          cardId: row.cardId,
          cardName: row.card.name,
          total: row.total,
          monthlyAmount: num(row.monthlyAmount),
          startMonth: row.startMonth,
          endMonth: row.endMonth,
          chargeDay: row.chargeDay,
        },
        month,
      );
      if (view) out.push(view);
    }
    return out;
  }

  async upsertInstallment(userId: string, inst: Installment): Promise<Installment> {
    await this.ensureDefaultUser();
    const data = {
      userId,
      cardId: inst.cardId,
      name: inst.name,
      total: inst.total,
      monthlyAmount: dec(inst.monthlyAmount),
      startMonth: inst.startMonth,
      endMonth: inst.endMonth,
      chargeDay: inst.chargeDay,
    };
    const row = await this.db.installment.upsert({
      where: { id: inst.id },
      update: data,
      create: { id: inst.id, ...data },
      include: { card: { select: { name: true } } },
    });
    const view = installmentInMonth(
      {
        id: row.id,
        name: row.name,
        cardId: row.cardId,
        cardName: row.card.name,
        total: row.total,
        monthlyAmount: num(row.monthlyAmount),
        startMonth: row.startMonth,
        endMonth: row.endMonth,
        chargeDay: row.chargeDay,
      },
      // Mês de referência: o mês corrente da parcela (se fora do período,
      // devolve a visão no mês inicial).
      row.startMonth,
    );
    // installmentInMonth nunca devolve null para startMonth.
    return view as Installment;
  }

  // ── Contas fixas ───────────────────────────────────────────────────────

  async listFixedBills(userId: string, month: string): Promise<FixedBill[]> {
    await this.ensureDefaultUser();
    const [rows, paid] = await Promise.all([
      this.db.fixedBill.findMany({ where: { userId }, orderBy: { day: 'asc' } }),
      this.db.fixedBillPayment.findMany({
        where: { userId, month },
        select: { fixedBillId: true },
      }),
    ]);
    const paidIds = new Set(paid.map((p) => p.fixedBillId));
    return rows.map((row) => toFixedBill(row, paidIds.has(row.id)));
  }

  async upsertFixedBill(userId: string, bill: FixedBill): Promise<FixedBill> {
    await this.ensureDefaultUser();
    const data = {
      userId,
      cardId: bill.cardId ?? null,
      name: bill.name,
      detail: bill.detail || null,
      day: bill.day,
      amount: dec(bill.amount),
      paymentMethod: bill.paymentMethod,
      isFixed: bill.isFixed,
      isRecurring: bill.isRecurring,
    };
    const row = await this.db.fixedBill.upsert({
      where: { id: bill.id },
      update: data,
      create: { id: bill.id, ...data },
    });
    return toFixedBill(row, bill.paid ?? false);
  }

  async deleteFixedBill(userId: string, id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.fixedBill.deleteMany({ where: { userId, id } });
  }

  async listDeletedFixedBillIds(userId: string): Promise<string[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.deletedFixedBill.findMany({
      where: { userId },
      select: { billId: true },
    });
    return rows.map((r) => r.billId);
  }

  async markFixedBillDeleted(userId: string, id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.deletedFixedBill.upsert({
      where: { userId_billId: { userId, billId: id } },
      update: {},
      create: { userId, billId: id },
    });
    // Se a conta existir no banco (manual), apaga de fato também.
    await this.db.fixedBill.deleteMany({ where: { userId, id } });
  }

  async listFixedBillOverrides(userId: string): Promise<FixedBill[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.fixedBill.findMany({
      where: { userId },
      orderBy: { day: 'asc' },
    });
    // No banco não há contas do "modelo": tudo aqui é criação/edição do
    // usuário (ou gerado ao confirmar uma sugestão).
    return rows.map((row) => toFixedBill(row, false));
  }

  // ── Recorrência: regras aprendidas e flags manuais ────────────────────

  async listRecurrenceRules(userId: string): Promise<RecurrenceRule[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.recurrenceRule.findMany({ where: { userId } });
    return rows.map((r) => ({
      descriptionKey: r.descriptionKey,
      isRecurring: r.isRecurring,
      isFixed: r.isFixed,
    }));
  }

  async saveRecurrenceRule(userId: string, rule: RecurrenceRule): Promise<RecurrenceRule> {
    await this.ensureDefaultUser();
    await this.db.recurrenceRule.upsert({
      where: { userId_descriptionKey: { userId, descriptionKey: rule.descriptionKey } },
      update: { isRecurring: rule.isRecurring, isFixed: rule.isFixed },
      create: { userId, ...rule },
    });
    return rule;
  }

  async listTxFlags(userId: string): Promise<TxFlag[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.txFlag.findMany({ where: { userId } });
    return rows.map((r) => ({
      txId: r.txId,
      isRecurring: r.isRecurring ?? undefined,
      isFixed: r.isFixed ?? undefined,
    }));
  }

  async saveTxFlag(userId: string, flag: TxFlag): Promise<TxFlag> {
    await this.ensureDefaultUser();
    const prev = await this.db.txFlag.findUnique({
      where: { userId_txId: { userId, txId: flag.txId } },
    });
    const merged: TxFlag = {
      txId: flag.txId,
      isRecurring: flag.isRecurring ?? prev?.isRecurring ?? undefined,
      isFixed: flag.isFixed ?? prev?.isFixed ?? undefined,
    };
    await this.db.txFlag.upsert({
      where: { userId_txId: { userId, txId: flag.txId } },
      update: { isRecurring: merged.isRecurring ?? null, isFixed: merged.isFixed ?? null },
      create: {
        userId,
        txId: flag.txId,
        isRecurring: merged.isRecurring ?? null,
        isFixed: merged.isFixed ?? null,
      },
    });
    return merged;
  }

  // ── Sugestões de recorrência resolvidas ───────────────────────────────

  private async listSuggestionIds(userId: string, action: string): Promise<string[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.suggestionResolution.findMany({
      where: { userId, action },
      select: { suggestionId: true },
    });
    return rows.map((r) => r.suggestionId);
  }

  async listDismissedSuggestions(userId: string): Promise<string[]> {
    return this.listSuggestionIds(userId, 'dismiss');
  }

  async dismissSuggestion(userId: string, id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.suggestionResolution.upsert({
      where: { userId_suggestionId: { userId, suggestionId: id } },
      update: { action: 'dismiss' },
      create: { userId, suggestionId: id, action: 'dismiss' },
    });
  }

  async listConfirmedSuggestions(userId: string): Promise<string[]> {
    return this.listSuggestionIds(userId, 'confirm');
  }

  async confirmSuggestion(userId: string, id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.suggestionResolution.upsert({
      where: { userId_suggestionId: { userId, suggestionId: id } },
      update: { action: 'confirm' },
      create: { userId, suggestionId: id, action: 'confirm' },
    });
  }

  // ── Conexões Pluggy ────────────────────────────────────────────────────

  async listPluggyItems(userId: string): Promise<PluggyItemRecord[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.pluggyItem.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toPluggyItem);
  }

  async savePluggyItem(
    item: Omit<PluggyItemRecord, 'createdAt' | 'updatedAt'>,
  ): Promise<PluggyItemRecord> {
    await this.ensureDefaultUser();
    const data = {
      userId: item.userId,
      itemId: item.itemId,
      connectorName: item.connectorName ?? null,
      status: item.status,
      lastSyncAt: item.lastSyncAt ?? null,
    };
    const row = await this.db.pluggyItem.upsert({
      where: { id: item.id },
      update: data,
      create: { id: item.id, ...data },
    });
    return toPluggyItem(row);
  }

  async deletePluggyItem(id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.pluggyItem.deleteMany({ where: { id } });
  }

  // ── Contas bancárias / de investimento ─────────────────────────────────

  async listAccounts(userId: string): Promise<AccountRecord[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.account.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toAccount);
  }

  async upsertAccount(
    userId: string,
    account: Omit<AccountRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<AccountRecord> {
    await this.ensureDefaultUser();
    const data = {
      userId,
      itemId: account.itemId ?? null,
      type: account.type,
      subtype: account.subtype ?? null,
      name: account.name,
      balance: dec(account.balance),
      currencyCode: account.currencyCode,
    };
    // pluggyId é a chave de idempotência do sync: a mesma conta da Pluggy
    // nunca cria duas linhas.
    if (account.pluggyId) {
      const row = await this.db.account.upsert({
        where: { pluggyId: account.pluggyId },
        update: data,
        create: { pluggyId: account.pluggyId, ...data },
      });
      return toAccount(row);
    }
    const row = await this.db.account.create({ data });
    return toAccount(row);
  }

  // ── Receita mensal ─────────────────────────────────────────────────────

  async getRevenue(userId: string, month: string): Promise<number> {
    await this.ensureDefaultUser();
    const agg = await this.db.revenue.aggregate({
      where: { userId, month },
      _sum: { amount: true },
    });
    return agg._sum.amount ? num(agg._sum.amount) : 0;
  }

  async upsertRevenue(
    userId: string,
    month: string,
    amount: number,
    source?: string,
  ): Promise<RevenueRecord> {
    await this.ensureDefaultUser();
    // source NULL não entra na unicidade do Postgres (cada NULL é distinto),
    // então a busca é por findFirst, não por upsert na chave única.
    const existing = await this.db.revenue.findFirst({
      where: { userId, month, source: source ?? null },
    });
    if (existing) {
      const row = await this.db.revenue.update({
        where: { id: existing.id },
        data: { amount: dec(amount) },
      });
      return toRevenue(row);
    }
    const row = await this.db.revenue.create({
      data: { userId, month, amount: dec(amount), source: source ?? null },
    });
    return toRevenue(row);
  }

  // ── Categorias ─────────────────────────────────────────────────────────

  async listCategories(userId: string): Promise<CategoryRecord[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.category.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toCategory);
  }

  async upsertCategory(userId: string, name: string, color: string): Promise<CategoryRecord> {
    await this.ensureDefaultUser();
    const row = await this.db.category.upsert({
      where: { userId_name: { userId, name } },
      update: { color },
      create: { userId, name, color },
    });
    return toCategory(row);
  }

  // ── Metas por categoria ────────────────────────────────────────────────

  async listCategoryGoals(userId: string): Promise<CategoryGoalRecord[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.categoryGoal.findMany({
      where: { userId },
      orderBy: { category: 'asc' },
    });
    return rows.map(toCategoryGoal);
  }

  async upsertCategoryGoal(
    userId: string,
    goal: { category: string; targetAmount: number },
  ): Promise<CategoryGoalRecord> {
    await this.ensureDefaultUser();
    const row = await this.db.categoryGoal.upsert({
      where: { userId_category: { userId, category: goal.category } },
      update: { targetAmount: dec(goal.targetAmount) },
      create: { userId, category: goal.category, targetAmount: dec(goal.targetAmount) },
    });
    return toCategoryGoal(row);
  }

  // ── Patrimônio físico ──────────────────────────────────────────────────

  async listPhysicalAssets(userId: string): Promise<PhysicalAssetRecord[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.physicalAsset.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toPhysicalAsset);
  }

  async createPhysicalAsset(
    userId: string,
    asset: { name: string; type: string; value: number },
  ): Promise<PhysicalAssetRecord> {
    await this.ensureDefaultUser();
    const row = await this.db.physicalAsset.create({
      data: { userId, name: asset.name, type: asset.type, value: dec(asset.value) },
    });
    return toPhysicalAsset(row);
  }

  async deletePhysicalAsset(userId: string, id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.physicalAsset.deleteMany({ where: { userId, id } });
  }

  // ── Perfil do usuário ──────────────────────────────────────────────────

  private static toProfile(row: {
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    photoUrl: string | null;
    passwordHash: string | null;
  }): ProfileRecord {
    return {
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      photoUrl: row.photoUrl,
      hasPassword: row.passwordHash !== null,
    };
  }

  private static toLoginUser(row: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    passwordHash: string | null;
  }): LoginUserRecord {
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      passwordHash: row.passwordHash,
    };
  }

  async getProfile(userId: string): Promise<ProfileRecord> {
    const row = await this.db.user.findUnique({ where: { id: userId } });
    if (!row) {
      return { firstName: null, lastName: null, email: null, photoUrl: null, hasPassword: false };
    }
    return PrismaFinanceRepository.toProfile(row);
  }

  async updateProfile(userId: string, patch: ProfilePatch): Promise<ProfileRecord> {
    const data: {
      firstName?: string | null;
      lastName?: string | null;
      email?: string;
      photoUrl?: string | null;
    } = {};
    if (patch.firstName !== undefined) data.firstName = patch.firstName;
    if (patch.lastName !== undefined) data.lastName = patch.lastName;
    // email é NOT NULL no banco (e a validação rejeita null): nunca vai
    // null para o update; sem e-mail no patch, o campo não muda.
    if (patch.email !== undefined && patch.email !== null) data.email = patch.email;
    if (patch.photoUrl !== undefined) data.photoUrl = patch.photoUrl;
    const row = await this.db.user.upsert({
      where: { id: userId },
      update: data,
      create: {
        id: userId,
        email: data.email ?? DEFAULT_USER_EMAIL,
        firstName: data.firstName ?? null,
        lastName: data.lastName ?? null,
        photoUrl: data.photoUrl ?? null,
      },
    });
    return PrismaFinanceRepository.toProfile(row);
  }

  // ── Login por usuário ────────────────────────────────────────────────

  async findLoginUser(identifier: string): Promise<LoginUserRecord | null> {
    const needle = normalizeName(identifier).toLowerCase();
    if (!needle) return null;
    // Poucos usuários (uma casa): busca todos com senha e compara na
    // aplicação, com normalização case-insensitive — o banco não precisa
    // de collation especial e o e-mail não vaza por timing de índice.
    const rows = await this.db.user.findMany({
      where: { passwordHash: { not: null } },
      select: { id: true, firstName: true, lastName: true, email: true, passwordHash: true },
    });
    for (const row of rows) {
      const email = normalizeEmail(row.email);
      const name = fullName(row.firstName ?? '', row.lastName ?? '').toLowerCase();
      if (needle === email || (name && needle === name)) {
        return PrismaFinanceRepository.toLoginUser(row);
      }
    }
    return null;
  }

  async getLoginUserById(id: string): Promise<LoginUserRecord | null> {
    const row = await this.db.user.findUnique({
      where: { id },
      select: { id: true, firstName: true, lastName: true, email: true, passwordHash: true },
    });
    return row ? PrismaFinanceRepository.toLoginUser(row) : null;
  }

  async hasAnyPassword(): Promise<boolean> {
    const count = await this.db.user.count({ where: { passwordHash: { not: null } } });
    return count > 0;
  }

  async setPasswordIfUnset(userId: string, passwordHash: string): Promise<boolean> {
    // updateMany com o filtro passwordHash null: atômico — se dois
    // pedidos chegarem juntos, só um grava.
    const res = await this.db.user.updateMany({
      where: { id: userId, passwordHash: null },
      data: { passwordHash },
    });
    return res.count === 1;
  }

  // ── Pagamento de contas fixas no mês ───────────────────────────────────

  async listPaidFixedBills(userId: string, month: string): Promise<string[]> {
    await this.ensureDefaultUser();
    const rows = await this.db.fixedBillPayment.findMany({
      where: { userId, month },
      select: { fixedBillId: true },
    });
    return rows.map((r) => r.fixedBillId);
  }

  async markFixedBillPaid(userId: string, billId: string, month: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.fixedBillPayment.upsert({
      where: { fixedBillId_month: { fixedBillId: billId, month } },
      update: {},
      create: { userId, fixedBillId: billId, month },
    });
  }
}
