/**
 * Ciclo de faturamento — matemática pura, sem depender de dados.
 *
 * O modelo do usuário: tudo que ele gasta num mês, ele paga no mês seguinte.
 * Cada cartão tem o seu ciclo, definido pelo dia de fechamento:
 *
 *   - A fatura do mês M cobre os gastos do dia (closeDay + 1) do mês M-1
 *     até o dia closeDay do mês M.
 *     Ex.: cartão que fecha no dia 1 — gastos de 02/dez a 01/jan pertencem
 *     à fatura de janeiro, paga em janeiro. (§8.14: quando o banco
 *     informa o mês da fatura do lançamento, ele vence esta janela.)
 *   - O vencimento da fatura é o dueDay: se dueDay > closeDay, vence no
 *     mesmo mês M; senão, vence no mês M+1 (ex.: fecha dia 28, vence dia 5
 *     → a fatura de dezembro vence em 05/jan).
 *   - O dia de fechamento pode não existir no mês (dia 31 em fevereiro):
 *     vale o último dia do mês.
 *
 * Todas as datas são criadas ao meio-dia local para evitar problemas de
 * horário de verão ao somar dias.
 */
import type { Card, MonthKey } from '@/lib/types';
import { addMonths, monthShort, parseMonthKey, toMonthKey } from '@/lib/month';
import { cycleDayForCalc } from '@/lib/card-limits';

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

/** Dia efetivo dentro do mês (dia 31 em fevereiro vira 28 ou 29). */
export function clampDay(day: number, year: number, monthIndex0: number): number {
  return Math.min(day, daysInMonth(year, monthIndex0));
}

function dateOf(year: number, monthIndex0: number, day: number): Date {
  return new Date(year, monthIndex0, clampDay(day, year, monthIndex0), 12);
}

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}

/** Data de fechamento (fim do ciclo) da fatura do mês `invoiceMonth`.
 * Cartão conectado sem fechamento informado (closeDay 0): o cálculo usa
 * o fallback documentado em cycleDayForCalc (vencimento), nunca o dia
 * 0 cru — que viraria o último dia do mês anterior sem ninguém ver. */
export function cycleEndDate(card: Card, invoiceMonth: MonthKey): Date {
  const { year, monthIndex0 } = parseMonthKey(invoiceMonth);
  return dateOf(year, monthIndex0, cycleDayForCalc(card.closeDay, card.dueDay).closeDay);
}

/**
 * Início do ciclo: o dia seguinte ao fechamento do mês anterior. Como os
 * ciclos se encadeiam sem buraco, o início nunca precisa de clamp.
 */
export function cycleStartDate(card: Card, invoiceMonth: MonthKey): Date {
  const prevEnd = cycleEndDate(card, addMonths(invoiceMonth, -1));
  const d = new Date(prevEnd);
  d.setDate(d.getDate() + 1);
  return d;
}

/** Início e fim do ciclo da fatura do mês, em ISO ('YYYY-MM-DD'). */
export function cycleRange(card: Card, invoiceMonth: MonthKey): { start: string; end: string } {
  return { start: isoDate(cycleStartDate(card, invoiceMonth)), end: isoDate(cycleEndDate(card, invoiceMonth)) };
}

/**
 * A qual fatura (mês) pertence um gasto feito nesta data neste cartão.
 * A data cai no ciclo cujo fechamento é o primeiro >= ela.
 */
/** Mês de fatura informado pela conexão ('YYYY-MM' ou data completa),
 * ou null quando ausente/inválido. */
export function validBillForecast(raw: string | undefined | null): MonthKey | null {
  if (!raw) return null;
  const m = raw.slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? (m as MonthKey) : null;
}

/**
 * A qual fatura pertence um lançamento de cartão (§8.14): o mês de
 * fatura que o BANCO informou para o lançamento (billForecast) é a
 * verdade — lançamento datado NO dia do fechamento já pode ser da
 * fatura seguinte (parcelas de 03/dez com fatura de janeiro, provado
 * com dados reais: a soma por forecast bateu centavo a centavo com a
 * fatura do banco, a janela por data errava na borda). Sem forecast
 * (lançamento manual), vale a janela teórica por closeDay. Cada
 * lançamento cai em exatamente uma fatura (conservação).
 */
export function invoiceMonthForTransaction(
  card: Card,
  tx: { date: string; billForecast?: string },
): MonthKey {
  return validBillForecast(tx.billForecast) ?? invoiceMonthForDate(card, tx.date);
}

export function invoiceMonthForDate(card: Card, dateISO: string): MonthKey {
  const txDate = parseISODate(dateISO);
  const monthKey = toMonthKey(txDate.getFullYear(), txDate.getMonth());
  const end = cycleEndDate(card, monthKey);
  if (txDate.getTime() <= end.getTime()) return monthKey;
  return addMonths(monthKey, 1);
}

/** Data de vencimento da fatura do mês `invoiceMonth`. A decisão
 * mesmo mês × mês seguinte usa os dias SEM clamp (§8.12): com clamp,
 * cartão fecha 31/vence 30 tinha a fatura de fevereiro vencendo em
 * fevereiro (fechamento clampado p/ 28 < 30) e a de janeiro também —
 * duas faturas no mesmo mês de vencimento e nenhuma em março, e o
 * Total despesas dobrava uma e perdia a outra. Sem clamp, o mês de
 * vencimento é função fixa do par (closeDay, dueDay) do cartão. */
export function dueDateForInvoice(card: Card, invoiceMonth: MonthKey): Date {
  const { year, monthIndex0 } = parseMonthKey(invoiceMonth);
  const calc = cycleDayForCalc(card.closeDay, card.dueDay);
  if (calc.dueDay > calc.closeDay) return dateOf(year, monthIndex0, calc.dueDay);
  return dateOf(year, monthIndex0 + 1, calc.dueDay);
}

/** Mês em que a fatura do mês `invoiceMonth` vence (o mês ou o seguinte). */
export function dueMonthForInvoice(card: Card, invoiceMonth: MonthKey): MonthKey {
  const due = dueDateForInvoice(card, invoiceMonth);
  return toMonthKey(due.getFullYear(), due.getMonth());
}

/**
 * De qual fatura (mês) é o vencimento que cai no mês `month`: a própria
 * fatura do mês (quando dueDay > closeDay) ou a do mês anterior.
 * Deslocamento FIXO por cartão (§8.12), nunca derivado do clamp do
 * mês: assim mês de vencimento ↔ fatura é bijeção para qualquer par
 * fecha/vence (1–31 × 1–31) — cada fatura entra em exatamente um mês
 * de despesas e um mês de vencimentos, nenhuma dobra nem some
 * (conservação provada em test-r312-dois-cartoes.cjs).
 */
export function invoiceMonthDueIn(card: Card, month: MonthKey): MonthKey {
  const calc = cycleDayForCalc(card.closeDay, card.dueDay);
  return calc.dueDay > calc.closeDay ? month : addMonths(month, -1);
}

/** "29/nov – 28/dez" — rótulo curto do ciclo para a interface. */
export function formatCycleRange(startISO: string, endISO: string): string {
  const fmt = (iso: string) => {
    const day = Number(iso.split('-')[2]);
    return `${String(day).padStart(2, '0')}/${monthShort(iso.slice(0, 7)).toLowerCase()}`;
  };
  return `${fmt(startISO)} – ${fmt(endISO)}`;
}
