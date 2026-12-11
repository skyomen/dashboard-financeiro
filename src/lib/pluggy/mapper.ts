/**
 * Mapeia os objetos crus da Pluggy para os tipos do app (src/lib/types.ts).
 * É aqui que o formato da API vira o modelo do dashboard — se a Pluggy mudar
 * um campo, só este arquivo muda.
 */
import type { PluggyAccount, PluggyBill, PluggyTransaction } from '@/lib/pluggy/client';
import type { Card, MonthKey, Transaction } from '@/lib/types';

export function mapPluggyTransaction(t: PluggyTransaction, cardId?: string): Transaction {
  const meta = t.creditCardMetadata;
  return {
    id: t.id,
    cardId,
    description: t.description,
    category: t.category ?? 'Outros',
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

/** Monta um Card do app a partir de uma conta de cartão da Pluggy. */
export function mapPluggyAccountToCard(a: PluggyAccount): Omit<Card, 'closeDay' | 'dueDay' | 'recurringCost'> & {
  closeDay: number;
  dueDay: number;
  recurringCost: number;
} {
  return {
    id: a.id,
    name: a.name,
    variant: a.subtype ?? a.creditCardMetadata?.brand ?? 'Cartão',
    last4: (a.number ?? '').slice(-4) || '••••',
    gradient: 'default',
    limit: 0, // TODO: a Pluggy não devolve limite direto — virá da fatura/contrato.
    closeDay: 0, // TODO: preencher com a próxima fatura (GET /bills).
    dueDay: 0, // TODO: preencher com a próxima fatura (GET /bills).
    recurringCost: 0, // TODO: calcular a partir das transações recorrentes.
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
