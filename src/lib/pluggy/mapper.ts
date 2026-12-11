/**
 * Mapeia os objetos crus da Pluggy para os tipos do app (src/lib/types.ts).
 * É aqui que o formato da API vira o modelo do dashboard — se a Pluggy mudar
 * um campo, só este arquivo muda.
 *
 * Cartão conectado (rodada 3.7): nome de exibição, banco identificado
 * (cor/logo), limites (total × ajustado × consumido × disponível) e
 * finais vêm todos da conexão — nada manual. Ver src/lib/banks.ts e
 * src/lib/card-limits.ts para as regras e os números reais.
 */
import type {
  PluggyAccount,
  PluggyBill,
  PluggyInvestment,
  PluggyTransaction,
} from '@/lib/pluggy/client';
import type { InvestmentPositionRecord } from '@/lib/db/repository';
import type { Card, MonthKey, Transaction } from '@/lib/types';
import {
  connectedCardDisplayName,
  identifyBank,
  isUltraviolet,
  type BankIdentity,
} from '@/lib/banks';
import { resolveCardLimits } from '@/lib/card-limits';
import { mapBankCategory, PENDING_CATEGORY } from '@/lib/categories';

export function mapPluggyTransaction(t: PluggyTransaction, cardId?: string): Transaction {
  const meta = t.creditCardMetadata;
  // Tarefa 7 — nada aleatório: categoria da conexão só entra se casar
  // com uma padrão (canônica ou dicionário de correspondência clara).
  // Sem correspondência, o lançamento nasce PENDENTE (fila de
  // categorização): gravamos o rótulo cru do banco na coluna para não
  // perder o dado (a leitura resolve para "A categorizar" e a revisão
  // mostra o rótulo como pista), nunca como categoria do app. Sem
  // rótulo nenhum, grava o estado pendente direto.
  const rawCategory = t.category?.trim() ? t.category.trim() : undefined;
  const mapped = mapBankCategory(rawCategory);
  return {
    id: t.id,
    cardId,
    description: t.description,
    category: mapped ?? rawCategory ?? PENDING_CATEGORY,
    categoryPending: !mapped,
    bankCategory: mapped ? undefined : rawCategory,
    amount: Math.abs(t.amount),
    date: t.date,
    type: t.type,
    status: t.status,
    installmentNumber: meta?.installmentNumber,
    totalInstallments: meta?.totalInstallments,
    billForecast: meta?.billForecastDate as MonthKey | undefined,
    paymentType: meta?.paymentType,
    // Importado da conexão com o banco: nunca excluível pelo app.
    manual: false,
  };
}

/** "Mastercard Black" a partir de brand/level; vazio quando não vem. */
export function cardVariantLabel(a: PluggyAccount): string {
  const brand = a.creditData?.brand ?? a.creditCardMetadata?.brand;
  const level = a.creditData?.level ?? a.creditCardMetadata?.level;
  const brandLabel = brand
    ? brand.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    : '';
  const levelLabel = level
    ? level.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    : '';
  // Ultravioleta já diz o nível no nome; "Mastercard Black" completa.
  return [brandLabel, levelLabel].filter(Boolean).join(' ');
}

/**
 * Monta um Card do app a partir de uma conta de cartão da Pluggy.
 * `itemBank` = banco identificado pela conta bancária/conector do
 * mesmo item (a conta de cartão não traz transferNumber); a
 * identificação do próprio cartão (nome/instituição) tem prioridade
 * quando existe. closeDay/dueDay são derivados no sync (faturas).
 */
export function mapPluggyAccountToCard(
  a: PluggyAccount,
  itemBank?: BankIdentity | null,
): Omit<Card, 'closeDay' | 'dueDay' | 'recurringCost'> & {
  closeDay: number;
  dueDay: number;
  recurringCost: number;
} {
  const bank =
    identifyBank({
      transferNumber: a.bankData?.transferNumber,
      institutionName: a.marketingName,
      cardName: a.name,
    }) ?? itemBank ?? null;
  const variant = cardVariantLabel(a);
  const limits = resolveCardLimits(a.creditData, a.balance);
  const ultraviolet = bank?.key === 'nubank' && isUltraviolet(a.name, variant);
  const additionalLast4 = (a.creditData?.additionalCards ?? [])
    .map((c) => String(c.number ?? '').replace(/\D/g, '').slice(-4))
    .filter((n) => n.length === 4);
  return {
    id: a.id,
    name: connectedCardDisplayName(a.name, bank, variant),
    variant,
    last4: (a.number ?? '').replace(/\D/g, '').slice(-4) || '••••',
    // Skin = banco identificado (Ultravioleta é preto, não roxo);
    // desconhecido fica no padrão, sem logo errado.
    gradient: bank ? (ultraviolet ? 'nubank-ultraviolet' : bank.key) : 'default',
    limit: limits.limit,
    closeDay: 0, // derivado no sync a partir das faturas/conta/transações
    dueDay: 0,
    recurringCost: 0,
    connected: true,
    bankKey: bank?.key,
    bankName: bank?.name,
    totalLimit: limits.totalLimit,
    adjustedLimit: limits.adjustedLimit,
    usedLimit: limits.used,
    availableLimit: limits.available,
    minimumPayment: limits.minimumPayment,
    additionalLast4: additionalLast4.length > 0 ? additionalLast4 : undefined,
    closeDayKnown: false,
  };
}

export function mapPluggyBill(b: PluggyBill): { id: string; total: number; dueDay: number; closeDay: number } {
  const due = b.dueDate ? new Date(b.dueDate) : null;
  const close = b.closeDate ? new Date(b.closeDate) : null;
  return {
    id: b.id,
    total: b.totalAmount ?? 0,
    dueDay: due ? due.getUTCDate() : 0,
    closeDay: close ? close.getUTCDate() : 0,
  };
}

/**
 * Posição de investimento da API → registro gravável (tarefa 11).
 * Espelho fiel: campo que não veio continua ausente (nunca 0
 * inventado, exceto balance, que a API sempre traz); status vai como
 * veio — filtrar resgatada/zerada é papel da leitura, não do sync.
 */
export function mapPluggyInvestment(
  inv: PluggyInvestment,
  userId: string,
): InvestmentPositionRecord {
  const round2 = (n: number | undefined): number | undefined =>
    n === undefined ? undefined : Math.round(n * 100) / 100;
  return {
    id: inv.id,
    userId,
    itemId: inv.itemId,
    name: inv.name,
    type: inv.type,
    subtype: inv.subtype,
    currencyCode: inv.currencyCode || 'BRL',
    balance: round2(inv.balance) ?? 0,
    amount: round2(inv.amount),
    amountOriginal: round2(inv.amountOriginal),
    amountProfit: round2(inv.amountProfit),
    amountWithdrawal: round2(inv.amountWithdrawal),
    taxes: round2(inv.taxes),
    taxes2: round2(inv.taxes2),
    value: inv.value,
    quantity: inv.quantity,
    rate: inv.rate,
    rateType: inv.rateType,
    ratePeriodicity: inv.ratePeriodicity,
    fixedAnnualRate: inv.fixedAnnualRate,
    taxExempt: inv.taxExempt,
    code: inv.code,
    isin: inv.isin,
    issuer: inv.issuer,
    issuerCNPJ: inv.issuerCNPJ,
    issueDate: inv.issueDate,
    purchaseDate: inv.purchaseDate,
    gracePeriodDate: inv.gracePeriodDate,
    dueDate: inv.dueDate,
    status: inv.status,
  };
}
