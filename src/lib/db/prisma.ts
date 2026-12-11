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
 * O app é de usuário único: `ensureDefaultUser()` cria (upsert, só o id
 * no retorno) o usuário `id = 'default'` antes de ESCRITAS com chave
 * estrangeira. Leituras NÃO chamam ensure (rodada 3: era uma escrita
 * disfarçada em quase toda leitura, devolvendo a linha inteira do
 * usuário — inclusive a foto — a cada instância fria) e selecionam só
 * as colunas usadas (`select` enxuto em tudo).
 */
import { Prisma, PrismaClient } from '@prisma/client';
import type {
  Account as PrismaAccount,
  Card as PrismaCard,
  Category as PrismaCategory,
  FixedBill as PrismaFixedBill,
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
  InvestmentPositionRecord,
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
import type { Card, FixedBill, Installment, InstallmentDef, Transaction } from '@/lib/types';
import { isManualTransactionId } from '@/lib/types';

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

// ── Selects enxutos (rodada 3): só as colunas que os conversores usam.
// Nada de photoUrl/userId/createdAt passeando em leitura que não precisa.
const CARD_SELECT = {
  id: true, name: true, variant: true, last4: true, gradient: true,
  limit: true, closeDay: true, dueDay: true, recurringCost: true,
  bankKey: true, bankName: true, totalLimit: true, adjustedLimit: true,
  usedLimit: true, availableLimit: true, minimumPayment: true,
  additionalLast4: true, closeDayKnown: true,
} as const;
/** Select anterior à migração 20261211_connected_card.sql (fallback). */
const CARD_SELECT_LEGACY = {
  id: true, name: true, variant: true, last4: true, gradient: true,
  limit: true, closeDay: true, dueDay: true, recurringCost: true,
} as const;

/**
 * A migração do cartão conectado ainda não foi aplicada (colunas
 * novas ausentes)? Mesmo padrão das sessões: o app funciona antes da
 * migração, só sem os campos novos — nunca quebra a leitura.
 */
export function isConnectedCardColumnsMissing(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 'P2022') return true;
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /column .* does not exist/i.test(message) || /does not exist in the current database/i.test(message);
}
const TX_SELECT = {
  // pluggyId entra SÓ para derivar `manual` (origem) — nunca sai daqui:
  // toTransaction devolve o booleano, não o id da Pluggy.
  id: true, pluggyId: true, cardId: true, description: true, category: true, amount: true,
  date: true, type: true, status: true, installmentNumber: true,
  totalInstallments: true, billForecast: true, paymentType: true,
  channel: true, accountLabel: true, isRecurring: true, isFixed: true,
  recurrenceSource: true,
} as const;
const TX_OVERRIDE_SELECT = {
  txId: true, cardId: true, description: true, category: true, amount: true,
  date: true, type: true, status: true, installmentNumber: true,
  totalInstallments: true, billForecast: true, paymentType: true,
  channel: true, accountLabel: true, isRecurring: true, isFixed: true,
} as const;
const FIXED_BILL_SELECT = {
  id: true, cardId: true, name: true, detail: true, day: true, amount: true,
  paymentMethod: true, isFixed: true, isRecurring: true,
  startMonth: true, endMonth: true, skippedMonths: true,
} as const;
/** Select anterior à migração 20261211_fixed_bill_window.sql (fallback). */
const FIXED_BILL_SELECT_LEGACY = {
  id: true, cardId: true, name: true, detail: true, day: true, amount: true,
  paymentMethod: true, isFixed: true, isRecurring: true,
} as const;
const ACCOUNT_SELECT = {
  id: true, userId: true, pluggyId: true, itemId: true, type: true,
  subtype: true, name: true, balance: true, currencyCode: true,
  bankKey: true, bankName: true, bankCode: true,
  createdAt: true, updatedAt: true,
} as const;
const ACCOUNT_SELECT_LEGACY = {
  id: true, userId: true, pluggyId: true, itemId: true, type: true,
  subtype: true, name: true, balance: true, currencyCode: true,
  createdAt: true, updatedAt: true,
} as const;
const PLUGGY_ITEM_SELECT = {
  id: true, userId: true, itemId: true, connectorName: true, status: true,
  lastSyncAt: true, createdAt: true, updatedAt: true,
} as const;
const INSTALLMENT_SELECT = {
  id: true, cardId: true, name: true, total: true, monthlyAmount: true,
  startMonth: true, endMonth: true, chargeDay: true,
  card: { select: { name: true } },
} as const;
/** Posições: só colunas da tela/arquivo do sync (egress enxuto). */
const INVESTMENT_POSITION_SELECT = {
  id: true, userId: true, itemId: true, name: true, type: true,
  subtype: true, currencyCode: true, balance: true, amount: true,
  amountOriginal: true, amountProfit: true, amountWithdrawal: true,
  taxes: true, taxes2: true, value: true, quantity: true, rate: true,
  rateType: true, ratePeriodicity: true, fixedAnnualRate: true,
  taxExempt: true, code: true, isin: true, issuer: true,
  issuerCNPJ: true, issueDate: true, purchaseDate: true,
  gracePeriodDate: true, dueDate: true, status: true,
} as const;

/**
 * A tabela investment_positions ainda não existe (migração
 * 20261211_investment_positions.sql não aplicada)? Mesmo padrão das
 * sessões/colunas do cartão: o app funciona antes, só sem posições.
 */
export function isInvestmentPositionsTableMissing(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 'P2021') return true;
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /table .* does not exist/i.test(message);
}
const PROFILE_SELECT = {
  firstName: true, lastName: true, email: true, photoUrl: true, passwordHash: true,
} as const;

type CardRow = Pick<PrismaCard, keyof typeof CARD_SELECT_LEGACY> &
  Partial<Pick<PrismaCard, Exclude<keyof typeof CARD_SELECT, keyof typeof CARD_SELECT_LEGACY>>>;
type TxRow = Pick<PrismaTransaction, keyof typeof TX_SELECT>;
type TxOverrideRow = Pick<PrismaTxOverride, keyof typeof TX_OVERRIDE_SELECT>;
type FixedBillRow = Pick<PrismaFixedBill, keyof typeof FIXED_BILL_SELECT_LEGACY> &
  Partial<Pick<PrismaFixedBill, 'startMonth' | 'endMonth' | 'skippedMonths'>>;
type AccountRow = Pick<PrismaAccount, keyof typeof ACCOUNT_SELECT_LEGACY> &
  Partial<Pick<PrismaAccount, Exclude<keyof typeof ACCOUNT_SELECT, keyof typeof ACCOUNT_SELECT_LEGACY>>>;
type PluggyItemRow = Pick<PrismaPluggyItem, keyof typeof PLUGGY_ITEM_SELECT>;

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

function toCard(row: CardRow): Card {
  return {
    id: row.id,
    name: row.name,
    variant: row.variant,
    last4: row.last4,
    gradient: row.gradient,
    limit: num(row.limit),
    closeDay: row.closeDay,
    dueDay: row.dueDay,
    recurringCost: num(row.recurringCost),
    bankKey: row.bankKey ?? undefined,
    bankName: row.bankName ?? undefined,
    totalLimit: row.totalLimit ? num(row.totalLimit) : undefined,
    adjustedLimit: row.adjustedLimit ? num(row.adjustedLimit) : undefined,
    usedLimit: row.usedLimit ? num(row.usedLimit) : undefined,
    availableLimit: row.availableLimit ? num(row.availableLimit) : undefined,
    minimumPayment: row.minimumPayment ? num(row.minimumPayment) : undefined,
    additionalLast4: row.additionalLast4
      ? row.additionalLast4.split(',').filter(Boolean)
      : undefined,
    closeDayKnown: row.closeDayKnown ?? row.closeDay > 0,
  };
}

function toTransaction(row: TxRow): Transaction {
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
    // Manual de verdade: sem pluggyId E id criado pelo app. Importado
    // antigo tem pluggyId nulo (o sync não preenchia a coluna), mas o
    // id é o UUID da Pluggy — não casa o prefixo e fica não-excluível.
    manual: !row.pluggyId && isManualTransactionId(row.id),
  };
}

/** Override (TxOverride) é a versão editada completa de uma transação. */
function toTransactionOverride(row: TxOverrideRow): Transaction {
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
    // O override não guarda a origem; ela se deriva do id original
    // (manual nasce com o prefixo do app; importado, com o UUID da
    // Pluggy). Quando há linha base, mergeTransactions usa a origem
    // da base — esta aqui cobre o override sozinho no intervalo.
    manual: isManualTransactionId(row.txId),
  };
}

/**
 * Janela da recorrência (§8.13) antes da migração das colunas: vive
 * codificada num marcador no fim do detail, removido na leitura —
 * mesmo espírito da conta manual no subtype. Depois da migração as
 * colunas mandam e a primeira gravação limpa o marcador.
 */
const FIXED_WINDOW_RE =
  /\n?\[settle:fixa(?: start=(\d{4}-\d{2}))?(?: end=(\d{4}-\d{2}))?(?: skip=([0-9,-]+))?\]\s*$/;

export function encodeFixedWindowDetail(bill: FixedBill): string {
  const base = (bill.detail ?? '').replace(FIXED_WINDOW_RE, '').trim();
  const parts: string[] = [];
  if (bill.startMonth) parts.push(`start=${bill.startMonth}`);
  if (bill.endMonth) parts.push(`end=${bill.endMonth}`);
  if (bill.skippedMonths && bill.skippedMonths.length > 0) {
    parts.push(`skip=${[...bill.skippedMonths].sort().join(',')}`);
  }
  if (parts.length === 0) return base;
  return `${base}\n[settle:fixa ${parts.join(' ')}]`.trim();
}

export function decodeFixedWindowDetail(detail: string | null | undefined): {
  detail: string;
  startMonth?: string;
  endMonth?: string | null;
  skippedMonths?: string[];
} {
  const raw = detail ?? '';
  const m = raw.match(FIXED_WINDOW_RE);
  if (!m) return { detail: raw };
  return {
    detail: raw.replace(FIXED_WINDOW_RE, '').trim(),
    startMonth: m[1] || undefined,
    endMonth: m[2] || null,
    skippedMonths: m[3] ? m[3].split(',').filter(Boolean) : [],
  };
}

function toFixedBill(row: FixedBillRow, paid: boolean): FixedBill {
  const decoded = decodeFixedWindowDetail(row.detail);
  // Colunas (pós-migração) vencem; marcador cobre o pré-migração e a
  // transição (conta criada antes, ainda não regravada).
  const hasColumns =
    row.startMonth !== undefined || row.endMonth !== undefined || row.skippedMonths !== undefined;
  return {
    id: row.id,
    name: row.name,
    detail: decoded.detail,
    day: row.day,
    amount: num(row.amount),
    paid,
    paymentMethod: row.paymentMethod as FixedBill['paymentMethod'],
    cardId: row.cardId ?? undefined,
    isFixed: row.isFixed,
    isRecurring: row.isRecurring,
    source: 'manual',
    startMonth: hasColumns ? row.startMonth ?? decoded.startMonth : decoded.startMonth,
    endMonth: hasColumns ? row.endMonth ?? decoded.endMonth ?? null : decoded.endMonth ?? null,
    skippedMonths: hasColumns
      ? row.skippedMonths
        ? row.skippedMonths.split(',').filter(Boolean)
        : decoded.skippedMonths ?? []
      : decoded.skippedMonths ?? [],
  };
}

function toAccount(row: AccountRow): AccountRecord {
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
    bankKey: row.bankKey ?? undefined,
    bankName: row.bankName ?? undefined,
    bankCode: row.bankCode ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toPluggyItem(row: PluggyItemRow): PluggyItemRecord {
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

function toRevenue(row: Pick<PrismaRevenue, 'id' | 'userId' | 'month' | 'amount' | 'source'>): RevenueRecord {
  return {
    id: row.id,
    userId: row.userId,
    month: row.month,
    amount: num(row.amount),
    source: row.source ?? undefined,
  };
}

function toCategory(row: Pick<PrismaCategory, 'id' | 'userId' | 'name' | 'color'>): CategoryRecord {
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

type InvestmentPositionRow = {
  id: string;
  userId: string;
  itemId: string;
  name: string;
  type: string;
  subtype: string | null;
  currencyCode: string;
  balance: Prisma.Decimal;
  amount: Prisma.Decimal | null;
  amountOriginal: Prisma.Decimal | null;
  amountProfit: Prisma.Decimal | null;
  amountWithdrawal: Prisma.Decimal | null;
  taxes: Prisma.Decimal | null;
  taxes2: Prisma.Decimal | null;
  value: Prisma.Decimal | null;
  quantity: Prisma.Decimal | null;
  rate: Prisma.Decimal | null;
  rateType: string | null;
  ratePeriodicity: string | null;
  fixedAnnualRate: Prisma.Decimal | null;
  taxExempt: boolean | null;
  code: string | null;
  isin: string | null;
  issuer: string | null;
  issuerCNPJ: string | null;
  issueDate: Date | null;
  purchaseDate: Date | null;
  gracePeriodDate: Date | null;
  dueDate: Date | null;
  status: string | null;
};

function toInvestmentPosition(row: InvestmentPositionRow): InvestmentPositionRecord {
  const opt = (d: Prisma.Decimal | null): number | undefined =>
    d === null ? undefined : num(d);
  const optDate = (d: Date | null): string | undefined =>
    d === null ? undefined : toISODate(d);
  return {
    id: row.id,
    userId: row.userId,
    itemId: row.itemId,
    name: row.name,
    type: row.type,
    subtype: row.subtype ?? undefined,
    currencyCode: row.currencyCode,
    balance: num(row.balance),
    amount: opt(row.amount),
    amountOriginal: opt(row.amountOriginal),
    amountProfit: opt(row.amountProfit),
    amountWithdrawal: opt(row.amountWithdrawal),
    taxes: opt(row.taxes),
    taxes2: opt(row.taxes2),
    value: opt(row.value),
    quantity: opt(row.quantity),
    rate: opt(row.rate),
    rateType: row.rateType ?? undefined,
    ratePeriodicity: row.ratePeriodicity ?? undefined,
    fixedAnnualRate: opt(row.fixedAnnualRate),
    taxExempt: row.taxExempt ?? undefined,
    code: row.code ?? undefined,
    isin: row.isin ?? undefined,
    issuer: row.issuer ?? undefined,
    issuerCNPJ: row.issuerCNPJ ?? undefined,
    issueDate: optDate(row.issueDate),
    purchaseDate: optDate(row.purchaseDate),
    gracePeriodDate: optDate(row.gracePeriodDate),
    dueDate: optDate(row.dueDate),
    status: row.status ?? undefined,
  };
}

export class PrismaFinanceRepository implements FinanceRepository {
  private db: DbClient;
  /** Promessa única da criação do usuário default (recriada se falhar). */
  private userPromise: Promise<void> | null = null;

  constructor(client: DbClient = prisma) {
    this.db = client;
  }

  /** Garante o usuário único antes de ESCRITA com FK (leitura nunca chama). */
  async ensureDefaultUser(): Promise<void> {
    if (!this.userPromise) {
      this.userPromise = this.db.user
        .upsert({
          where: { id: DEFAULT_USER_ID },
          update: {},
          create: { id: DEFAULT_USER_ID, email: DEFAULT_USER_EMAIL },
          select: { id: true },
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
    try {
      const rows = await this.db.card.findMany({
        where: { userId },
        orderBy: { name: 'asc' },
        select: CARD_SELECT,
      });
      return rows.map(toCard);
    } catch (err) {
      if (!isConnectedCardColumnsMissing(err)) throw err;
      // Fallback pré-migração: limites novos voltam ausentes. Logado
      // para não mascarar em silêncio um cartão conectado sem limites
      // (rodada 3.9 tarefa 2) — a UI trata como "ainda não sincronizado".
      console.warn('[cards] colunas do cartão conectado ausentes; leitura legada.');
      const rows = await this.db.card.findMany({
        where: { userId },
        orderBy: { name: 'asc' },
        select: CARD_SELECT_LEGACY,
      });
      return rows.map(toCard);
    }
  }

  async upsertCard(userId: string, card: Card): Promise<Card> {
    await this.ensureDefaultUser();
    const legacy = {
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
    const data = {
      ...legacy,
      bankKey: card.bankKey ?? null,
      bankName: card.bankName ?? null,
      totalLimit: card.totalLimit !== undefined ? dec(card.totalLimit) : null,
      adjustedLimit: card.adjustedLimit !== undefined ? dec(card.adjustedLimit) : null,
      usedLimit: card.usedLimit !== undefined ? dec(card.usedLimit) : null,
      availableLimit: card.availableLimit !== undefined ? dec(card.availableLimit) : null,
      minimumPayment: card.minimumPayment !== undefined ? dec(card.minimumPayment) : null,
      additionalLast4: card.additionalLast4?.length ? card.additionalLast4.join(',') : null,
      closeDayKnown: card.closeDayKnown ?? card.closeDay > 0,
    };
    try {
      const row = await this.db.card.upsert({
        where: { id: card.id },
        update: data,
        create: { id: card.id, ...data },
        select: CARD_SELECT,
      });
      return toCard(row);
    } catch (err) {
      // Antes da migração: grava o essencial (nome, cor do banco,
      // limite efetivo, ciclo) nas colunas antigas — o detalhe só
      // ganha total/ajustado depois da migração + novo sync.
      if (!isConnectedCardColumnsMissing(err)) throw err;
      console.warn('[cards] colunas do cartão conectado ausentes; escrita legada (limites novos não gravados).');
      const row = await this.db.card.upsert({
        where: { id: card.id },
        update: legacy,
        create: { id: card.id, ...legacy },
        select: CARD_SELECT_LEGACY,
      });
      return { ...toCard(row), ...card, id: row.id };
    }
  }

  // ── Transações ─────────────────────────────────────────────────────────

  async listTransactions(userId: string, month: string): Promise<Transaction[]> {
    const { gte, lt } = monthRange(month);
    const rows = await this.db.transaction.findMany({
      where: { userId, date: { gte, lt } },
      orderBy: { date: 'desc' },
      select: TX_SELECT,
    });
    return rows.map(toTransaction);
  }

  async listTransactionsRange(
    userId: string,
    fromMonth: string,
    toMonth: string,
  ): Promise<Transaction[]> {
    const { gte } = monthRange(fromMonth);
    const { lt } = monthRange(toMonth);
    const rows = await this.db.transaction.findMany({
      where: { userId, date: { gte, lt } },
      orderBy: { date: 'desc' },
      select: TX_SELECT,
    });
    return rows.map(toTransaction);
  }

  async listTransactionsForAccountLabels(
    userId: string,
    labels: string[],
  ): Promise<Transaction[]> {
    if (labels.length === 0) return [];
    const rows = await this.db.transaction.findMany({
      where: { userId, accountLabel: { in: labels } },
      orderBy: { date: 'desc' },
      select: TX_SELECT,
    });
    return rows.map(toTransaction);
  }

  async getTransactionById(userId: string, id: string): Promise<Transaction | null> {
    const row = await this.db.transaction.findFirst({ where: { userId, id }, select: TX_SELECT });
    return row ? toTransaction(row) : null;
  }

  async upsertTransactions(userId: string, txs: Transaction[]): Promise<number> {
    await this.ensureDefaultUser();
    if (txs.length === 0) return 0;
    await this.db.$transaction(
      txs.map((tx) => {
        const data = {
          userId,
          // Origem persistida: importado grava pluggyId = id da Pluggy
          // (antes a coluna ficava nula também para importado, e a
          // origem só se lia pelo prefixo do id); manual grava nulo.
          // manual indefinido não toca a coluna.
          ...(tx.manual === false
            ? { pluggyId: tx.id }
            : tx.manual === true
              ? { pluggyId: null }
              : {}),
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
          select: { id: true },
        });
      }),
    );
    return txs.length;
  }

  async listTxOverrides(userId: string): Promise<Transaction[]> {
    const rows = await this.db.txOverride.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      select: TX_OVERRIDE_SELECT,
    });
    return rows.map(toTransactionOverride);
  }

  private txOverrideData(userId: string, tx: Transaction) {
    return {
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
  }

  async saveTxOverride(userId: string, tx: Transaction): Promise<Transaction> {
    await this.ensureDefaultUser();
    const data = this.txOverrideData(userId, tx);
    const row = await this.db.txOverride.upsert({
      where: { txId: tx.id },
      update: data,
      create: { txId: tx.id, ...data },
      select: TX_OVERRIDE_SELECT,
    });
    return toTransactionOverride(row);
  }

  /** Lote numa transação só (categorizar iguais, §8.17): antes era um
   * upsert aguardado por lançamento igual — N idas sequenciais ao
   * banco numa conexão só. */
  async saveTxOverrides(userId: string, txs: Transaction[]): Promise<void> {
    if (txs.length === 0) return;
    await this.ensureDefaultUser();
    await this.db.$transaction(
      txs.map((tx) => {
        const data = this.txOverrideData(userId, tx);
        return this.db.txOverride.upsert({
          where: { txId: tx.id },
          update: data,
          create: { txId: tx.id, ...data },
          select: { id: true },
        });
      }),
    );
  }

  async deleteTransaction(userId: string, id: string): Promise<boolean> {
    // Uma transação de banco só: lançamento + override + flag daquele
    // id, tudo escopado por userId. A regra aprendida genérica
    // (recurrence_rules) fica — ela classifica os próximos iguais.
    const [flags, overrides, txs] = await this.db.$transaction([
      this.db.txFlag.deleteMany({ where: { userId, txId: id } }),
      this.db.txOverride.deleteMany({ where: { userId, txId: id } }),
      this.db.transaction.deleteMany({ where: { userId, id } }),
    ]);
    return flags.count + overrides.count + txs.count > 0;
  }

  // ── Parcelas ───────────────────────────────────────────────────────────

  async listInstallments(userId: string, month: string): Promise<Installment[]> {
    const rows = await this.db.installment.findMany({
      where: { userId, startMonth: { lte: month }, endMonth: { gte: month } },
      select: INSTALLMENT_SELECT,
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

  async listInstallmentDefs(
    userId: string,
    fromMonth: string,
    toMonth: string,
  ): Promise<InstallmentDef[]> {
    const rows = await this.db.installment.findMany({
      where: { userId, startMonth: { lte: toMonth }, endMonth: { gte: fromMonth } },
      select: INSTALLMENT_SELECT,
      orderBy: { name: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      cardId: row.cardId,
      cardName: row.card.name,
      total: row.total,
      monthlyAmount: num(row.monthlyAmount),
      startMonth: row.startMonth,
      endMonth: row.endMonth,
      chargeDay: row.chargeDay,
    }));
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
      select: INSTALLMENT_SELECT,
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

  private async fixedBillRows(
    userId: string,
    paidMonth?: string,
  ): Promise<(FixedBillRow & { payments?: { fixedBillId: string }[] })[]> {
    // paidMonth: traz junto os pagamentos daquele mês (1 consulta só).
    const payments = paidMonth
      ? { payments: { where: { userId, month: paidMonth }, select: { fixedBillId: true } } }
      : {};
    try {
      return await this.db.fixedBill.findMany({
        where: { userId },
        orderBy: { day: 'asc' },
        select: { ...FIXED_BILL_SELECT, ...payments },
      });
    } catch (err) {
      // Migração 20261211_fixed_bill_window.sql ainda não aplicada:
      // lê sem as colunas (janela vem do marcador no detail).
      if (!isConnectedCardColumnsMissing(err)) throw err;
      return this.db.fixedBill.findMany({
        where: { userId },
        orderBy: { day: 'asc' },
        select: { ...FIXED_BILL_SELECT_LEGACY, ...payments },
      });
    }
  }

  async listFixedBills(userId: string, month: string): Promise<FixedBill[]> {
    // Pagamentos do mês vêm na MESMA consulta (relação payments,
    // §8.17): com connection_limit=1 o Promise.all anterior enfileirava
    // duas idas ao banco por carregamento.
    const rows = await this.fixedBillRows(userId, month);
    return rows.map((row) => toFixedBill(row, (row.payments?.length ?? 0) > 0));
  }

  async upsertFixedBill(userId: string, bill: FixedBill): Promise<FixedBill> {
    await this.ensureDefaultUser();
    const base = {
      userId,
      cardId: bill.cardId ?? null,
      name: bill.name,
      day: bill.day,
      amount: dec(bill.amount),
      paymentMethod: bill.paymentMethod,
      isFixed: bill.isFixed,
      isRecurring: bill.isRecurring,
    };
    try {
      const data = {
        ...base,
        // Pós-migração: janela nas colunas, detail limpo do marcador.
        detail: decodeFixedWindowDetail(bill.detail).detail || null,
        startMonth: bill.startMonth ?? null,
        endMonth: bill.endMonth ?? null,
        skippedMonths:
          bill.skippedMonths && bill.skippedMonths.length > 0
            ? [...bill.skippedMonths].sort().join(',')
            : null,
      };
      const row = await this.db.fixedBill.upsert({
        where: { id: bill.id },
        update: data,
        create: { id: bill.id, ...data },
        select: FIXED_BILL_SELECT,
      });
      return toFixedBill(row, bill.paid ?? false);
    } catch (err) {
      // Pré-migração: grava sem as colunas, janela codificada no
      // detail — prazo/exclusão com escopo funcionam antes dela.
      if (!isConnectedCardColumnsMissing(err)) throw err;
      const data = { ...base, detail: encodeFixedWindowDetail(bill) || null };
      const row = await this.db.fixedBill.upsert({
        where: { id: bill.id },
        update: data,
        create: { id: bill.id, ...data },
        select: FIXED_BILL_SELECT_LEGACY,
      });
      return toFixedBill(row, bill.paid ?? false);
    }
  }

  async deleteFixedBill(userId: string, id: string): Promise<void> {
    await this.db.fixedBill.deleteMany({ where: { userId, id } });
  }

  async listDeletedFixedBillIds(userId: string): Promise<string[]> {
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
      select: { id: true },
    });
    // Se a conta existir no banco (manual), apaga de fato também.
    await this.db.fixedBill.deleteMany({ where: { userId, id } });
  }

  async listFixedBillOverrides(userId: string): Promise<FixedBill[]> {
    const rows = await this.fixedBillRows(userId);
    // No banco não há contas do "modelo": tudo aqui é criação/edição do
    // usuário (ou gerado ao confirmar uma sugestão).
    return rows.map((row) => toFixedBill(row, false));
  }

  // ── Recorrência: regras aprendidas e flags manuais ────────────────────

  async listRecurrenceRules(userId: string): Promise<RecurrenceRule[]> {
    try {
      const rows = await this.db.recurrenceRule.findMany({
        where: { userId },
        select: { descriptionKey: true, isRecurring: true, isFixed: true, category: true },
      });
      return rows.map((r) => ({
        descriptionKey: r.descriptionKey,
        isRecurring: r.isRecurring,
        isFixed: r.isFixed,
        category: r.category ?? undefined,
      }));
    } catch (err) {
      // Migração 20261211_category_rules.sql ainda não aplicada: lê
      // sem a coluna (o aprendizado é derivado dos overrides na
      // leitura — ver mergeTransactions). Nunca quebra o carregamento.
      if (!isConnectedCardColumnsMissing(err)) throw err;
      const rows = await this.db.recurrenceRule.findMany({
        where: { userId },
        select: { descriptionKey: true, isRecurring: true, isFixed: true },
      });
      return rows.map((r) => ({
        descriptionKey: r.descriptionKey,
        isRecurring: r.isRecurring,
        isFixed: r.isFixed,
      }));
    }
  }

  /** Uma regra pela chave única (userId, descriptionKey) — sem listar
   * todas para achar uma (§8.17). Pré-migração da coluna category: lê
   * sem ela, mesmo fallback da listagem. */
  async getRecurrenceRule(
    userId: string,
    descriptionKey: string,
  ): Promise<RecurrenceRule | null> {
    try {
      const row = await this.db.recurrenceRule.findUnique({
        where: { userId_descriptionKey: { userId, descriptionKey } },
        select: { descriptionKey: true, isRecurring: true, isFixed: true, category: true },
      });
      return row
        ? { ...row, category: row.category ?? undefined }
        : null;
    } catch (err) {
      if (!isConnectedCardColumnsMissing(err)) throw err;
      const row = await this.db.recurrenceRule.findUnique({
        where: { userId_descriptionKey: { userId, descriptionKey } },
        select: { descriptionKey: true, isRecurring: true, isFixed: true },
      });
      return row ?? null;
    }
  }

  async saveRecurrenceRule(userId: string, rule: RecurrenceRule): Promise<RecurrenceRule> {
    await this.ensureDefaultUser();
    // Preserva a categoria aprendida quando quem salva é a marcação
    // fixa/recorrente (category ausente), e vice-versa os flags são os
    // que o chamador mandou (ele lê a regra atual antes, quando importa).
    let category = rule.category;
    if (category === undefined) {
      const prev = await this.getRecurrenceRule(userId, rule.descriptionKey);
      category = prev?.category;
    }
    const merged: RecurrenceRule = { ...rule, category };
    try {
      await this.db.recurrenceRule.upsert({
        where: { userId_descriptionKey: { userId, descriptionKey: rule.descriptionKey } },
        update: { isRecurring: rule.isRecurring, isFixed: rule.isFixed, category: category ?? null },
        create: { userId, descriptionKey: rule.descriptionKey, isRecurring: rule.isRecurring, isFixed: rule.isFixed, category: category ?? null },
        select: { id: true },
      });
    } catch (err) {
      if (!isConnectedCardColumnsMissing(err)) throw err;
      // Pré-migração: grava flags sem a coluna; a categoria aprendida
      // continua valendo via overrides (derivado na leitura).
      await this.db.recurrenceRule.upsert({
        where: { userId_descriptionKey: { userId, descriptionKey: rule.descriptionKey } },
        update: { isRecurring: rule.isRecurring, isFixed: rule.isFixed },
        create: { userId, descriptionKey: rule.descriptionKey, isRecurring: rule.isRecurring, isFixed: rule.isFixed },
        select: { id: true },
      });
    }
    return merged;
  }

  async listTxFlags(userId: string): Promise<TxFlag[]> {
    const rows = await this.db.txFlag.findMany({
      where: { userId },
      select: { txId: true, isRecurring: true, isFixed: true },
    });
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
      select: { isRecurring: true, isFixed: true },
    });
    const merged: TxFlag = {
      txId: flag.txId,
      isRecurring: flag.isRecurring ?? prev?.isRecurring ?? undefined,
      isFixed: flag.isFixed ?? prev?.isFixed ?? undefined,
    };
    await this.db.txFlag.upsert({
      where: { userId_txId: { userId, txId: flag.txId } },
      select: { id: true },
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
      select: { id: true },
    });
  }

  async listConfirmedSuggestions(userId: string): Promise<string[]> {
    return this.listSuggestionIds(userId, 'confirm');
  }

  /** Dispensadas + confirmadas numa consulta só (§8.17). */
  async listSuggestionResolutions(
    userId: string,
  ): Promise<{ dismissed: string[]; confirmed: string[] }> {
    const rows = await this.db.suggestionResolution.findMany({
      where: { userId },
      select: { suggestionId: true, action: true },
    });
    return {
      dismissed: rows.filter((r) => r.action === 'dismiss').map((r) => r.suggestionId),
      confirmed: rows.filter((r) => r.action === 'confirm').map((r) => r.suggestionId),
    };
  }

  async confirmSuggestion(userId: string, id: string): Promise<void> {
    await this.ensureDefaultUser();
    await this.db.suggestionResolution.upsert({
      where: { userId_suggestionId: { userId, suggestionId: id } },
      update: { action: 'confirm' },
      create: { userId, suggestionId: id, action: 'confirm' },
      select: { id: true },
    });
  }

  // ── Conexões Pluggy ────────────────────────────────────────────────────

  async listPluggyItems(userId: string): Promise<PluggyItemRecord[]> {
    const rows = await this.db.pluggyItem.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: PLUGGY_ITEM_SELECT,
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
      select: PLUGGY_ITEM_SELECT,
    });
    return toPluggyItem(row);
  }

  async deletePluggyItem(id: string): Promise<void> {
    await this.db.pluggyItem.deleteMany({ where: { id } });
  }

  // ── Contas bancárias / de investimento ─────────────────────────────────

  async listAccounts(userId: string): Promise<AccountRecord[]> {
    try {
      const rows = await this.db.account.findMany({
        where: { userId },
        orderBy: { name: 'asc' },
        select: ACCOUNT_SELECT,
      });
      return rows.map(toAccount);
    } catch (err) {
      if (!isConnectedCardColumnsMissing(err)) throw err;
      const rows = await this.db.account.findMany({
        where: { userId },
        orderBy: { name: 'asc' },
        select: ACCOUNT_SELECT_LEGACY,
      });
      return rows.map(toAccount);
    }
  }

  async upsertAccount(
    userId: string,
    account: Omit<AccountRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<AccountRecord> {
    await this.ensureDefaultUser();
    const legacy = {
      userId,
      itemId: account.itemId ?? null,
      type: account.type,
      subtype: account.subtype ?? null,
      name: account.name,
      balance: dec(account.balance),
      currencyCode: account.currencyCode,
    };
    const data = {
      ...legacy,
      bankKey: account.bankKey ?? null,
      bankName: account.bankName ?? null,
      bankCode: account.bankCode ?? null,
    };
    const write = async (
      d: typeof data | typeof legacy,
      select: typeof ACCOUNT_SELECT | typeof ACCOUNT_SELECT_LEGACY,
    ) => {
      // pluggyId é a chave de idempotência do sync: a mesma conta da
      // Pluggy nunca cria duas linhas.
      if (account.pluggyId) {
        return this.db.account.upsert({
          where: { pluggyId: account.pluggyId },
          update: d,
          create: { pluggyId: account.pluggyId, ...d },
          select,
        });
      }
      return this.db.account.create({ data: d, select });
    };
    try {
      return toAccount(await write(data, ACCOUNT_SELECT));
    } catch (err) {
      if (!isConnectedCardColumnsMissing(err)) throw err;
      return toAccount(await write(legacy, ACCOUNT_SELECT_LEGACY));
    }
  }

  // ── Receita mensal ─────────────────────────────────────────────────────

  async getRevenue(userId: string, month: string): Promise<number> {
    const agg = await this.db.revenue.aggregate({
      where: { userId, month },
      _sum: { amount: true },
    });
    return agg._sum.amount ? num(agg._sum.amount) : 0;
  }

  async listRevenues(
    userId: string,
    fromMonth: string,
    toMonth: string,
  ): Promise<{ month: string; amount: number }[]> {
    const rows = await this.db.revenue.groupBy({
      by: ['month'],
      where: { userId, month: { gte: fromMonth, lte: toMonth } },
      _sum: { amount: true },
    });
    return rows.map((r) => ({ month: r.month, amount: r._sum.amount ? num(r._sum.amount) : 0 }));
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
      select: { id: true, userId: true, month: true, amount: true, source: true },
    });
    if (existing) {
      const row = await this.db.revenue.update({
        where: { id: existing.id },
        data: { amount: dec(amount) },
        select: { id: true, userId: true, month: true, amount: true, source: true },
      });
      return toRevenue(row);
    }
    const row = await this.db.revenue.create({
      data: { userId, month, amount: dec(amount), source: source ?? null },
      select: { id: true, userId: true, month: true, amount: true, source: true },
    });
    return toRevenue(row);
  }

  // ── Categorias ─────────────────────────────────────────────────────────

  async listCategories(userId: string): Promise<CategoryRecord[]> {
    const rows = await this.db.category.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      select: { id: true, userId: true, name: true, color: true },
    });
    return rows.map(toCategory);
  }

  async upsertCategory(userId: string, name: string, color: string): Promise<CategoryRecord> {
    await this.ensureDefaultUser();
    const row = await this.db.category.upsert({
      where: { userId_name: { userId, name } },
      update: { color },
      create: { userId, name, color },
      select: { id: true, userId: true, name: true, color: true },
    });
    return toCategory(row);
  }

  // ── Metas por categoria ────────────────────────────────────────────────

  async listCategoryGoals(userId: string): Promise<CategoryGoalRecord[]> {
    const rows = await this.db.categoryGoal.findMany({
      where: { userId },
      orderBy: { category: 'asc' },
      select: { id: true, userId: true, category: true, targetAmount: true },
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
      select: { id: true, userId: true, category: true, targetAmount: true },
    });
    return toCategoryGoal(row);
  }

  // ── Patrimônio físico ──────────────────────────────────────────────────

  async listPhysicalAssets(userId: string): Promise<PhysicalAssetRecord[]> {
    const rows = await this.db.physicalAsset.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      select: { id: true, userId: true, name: true, type: true, value: true },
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
      select: { id: true, userId: true, name: true, type: true, value: true },
    });
    return toPhysicalAsset(row);
  }

  async deletePhysicalAsset(userId: string, id: string): Promise<void> {
    await this.db.physicalAsset.deleteMany({ where: { userId, id } });
  }

  // ── Posições de investimento (tarefa 11) ─────────────────────────────

  async listActiveInvestmentPositions(
    userId: string,
  ): Promise<InvestmentPositionRecord[]> {
    try {
      // Filtro no banco: só contável (ACTIVE, saldo > 0, BRL) passeia —
      // histórico resgatado/zerado fica na tabela, fora do payload.
      const rows = await this.db.investmentPosition.findMany({
        where: { userId, status: 'ACTIVE', balance: { gt: 0 }, currencyCode: 'BRL' },
        orderBy: { balance: 'desc' },
        select: INVESTMENT_POSITION_SELECT,
      });
      return rows.map(toInvestmentPosition);
    } catch (err) {
      // Pré-migração: sem tabela, sem posições (contas INVESTMENT
      // continuam valendo, como antes). Nunca quebra o carregamento.
      if (!isInvestmentPositionsTableMissing(err)) throw err;
      return [];
    }
  }

  async replaceInvestmentPositions(
    userId: string,
    itemId: string,
    positions: InvestmentPositionRecord[],
  ): Promise<number | null> {
    await this.ensureDefaultUser();
    const decOpt = (n: number | undefined): Prisma.Decimal | null =>
      n === undefined ? null : dec(n);
    const dateOpt = (iso: string | undefined): Date | null =>
      iso ? toDate(iso) : null;
    try {
      // Espelho do item numa transação: upsert de tudo que veio
      // (resgatada atualiza o status e sai da leitura) + apaga o que
      // o banco não lista mais (posição que sumiu não fica ativa
      // fantasma no patrimônio).
      await this.db.$transaction([
        ...positions.map((p) => {
          const data = {
            userId,
            itemId,
            name: p.name,
            type: p.type,
            subtype: p.subtype ?? null,
            currencyCode: p.currencyCode || 'BRL',
            balance: dec(p.balance),
            amount: decOpt(p.amount),
            amountOriginal: decOpt(p.amountOriginal),
            amountProfit: decOpt(p.amountProfit),
            amountWithdrawal: decOpt(p.amountWithdrawal),
            taxes: decOpt(p.taxes),
            taxes2: decOpt(p.taxes2),
            value: decOpt(p.value),
            quantity: decOpt(p.quantity),
            rate: decOpt(p.rate),
            rateType: p.rateType ?? null,
            ratePeriodicity: p.ratePeriodicity ?? null,
            fixedAnnualRate: decOpt(p.fixedAnnualRate),
            taxExempt: p.taxExempt ?? null,
            code: p.code ?? null,
            isin: p.isin ?? null,
            issuer: p.issuer ?? null,
            issuerCNPJ: p.issuerCNPJ ?? null,
            issueDate: dateOpt(p.issueDate),
            purchaseDate: dateOpt(p.purchaseDate),
            gracePeriodDate: dateOpt(p.gracePeriodDate),
            dueDate: dateOpt(p.dueDate),
            status: p.status ?? null,
          };
          return this.db.investmentPosition.upsert({
            where: { id: p.id },
            update: data,
            create: { id: p.id, ...data },
            select: { id: true },
          });
        }),
        this.db.investmentPosition.deleteMany({
          where: {
            userId,
            itemId,
            ...(positions.length > 0
              ? { id: { notIn: positions.map((p) => p.id) } }
              : {}),
          },
        }),
      ]);
      return positions.length;
    } catch (err) {
      // Pré-migração: nada gravado (null honesto) — o sync de contas/
      // transações não falha por causa disso; depois da migração, o
      // próximo sync grava.
      if (!isInvestmentPositionsTableMissing(err)) throw err;
      return null;
    }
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
    const row = await this.db.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT });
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
      select: PROFILE_SELECT,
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

  async updatePasswordHash(userId: string, passwordHash: string): Promise<boolean> {
    // Troca de senha (Segurança): a rota já conferiu a senha atual com
    // bcrypt; aqui só o hash novo é gravado (nunca a senha em texto).
    const res = await this.db.user.updateMany({
      where: { id: userId },
      data: { passwordHash },
    });
    return res.count === 1;
  }

  // ── Pagamento de contas fixas no mês ───────────────────────────────────

  async listPaidFixedBills(userId: string, month: string): Promise<string[]> {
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
      select: { id: true },
    });
  }
}
