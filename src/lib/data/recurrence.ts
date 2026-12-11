import type { MonthKey, PaymentMethod, RecurrenceSuggestion, Transaction } from '@/lib/types';
import { isNonExpenseAccountDebit } from '@/lib/categories';

/**
 * Detecção de recorrência por padrão — camada 1 do modelo de contas fixas
 * e recorrentes.
 *
 * Ideia: uma cobrança é recorrente quando a mesma descrição (normalizada),
 * no mesmo canal/cartão, aparece em meses distintos com valor parecido.
 * Parcelas são ignoradas (já são tratadas na página de Parcelas) e só
 * débitos entram na análise — receita não é recorrência de gasto.
 *
 * Regras de detecção:
 * - no mínimo 3 ocorrências em meses distintos;
 * - valor dentro de ±15% da mediana (cobre reajustes pequenos, exclui
 *   gastos variáveis como supermercado e restaurante);
 * - confiança cresce com o nº de ocorrências e com a estabilidade do valor.
 *
 * A detecção é pura (sem estado): quem decide o que já foi confirmado ou
 * dispensado é o provedor, filtrando pelo repositório.
 */

/** Quantos meses de histórico a detecção analisa. */
export const DETECTION_WINDOW_MONTHS = 6;
/** Ocorrências mínimas em meses distintos para virar sugestão. */
export const MIN_OCCURRENCES = 3;
/** Tolerância do valor em torno da mediana (15%). */
export const AMOUNT_TOLERANCE = 0.15;

/** Normaliza uma descrição para agrupar cobranças iguais: minúsculas, sem
 * acento, sem números e sem pontuação — "TIM Controle" e "TIM CONTROLE 01"
 * viram a mesma chave. */
export function normalizeDescription(description: string): string {
  return description
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canal da sugestão (§8.14): lançamento de conta sem canal informado
 * NÃO é cartão — o fallback antigo ('cartao' sem cardId) gerou fixa
 * 'cartao' sem cartão ao aceitar sugestão de Pix de conta. Sem
 * cardId, o canal honesto é débito em conta.
 */
function channelOf(tx: Transaction): PaymentMethod {
  if (tx.channel && tx.channel !== 'cartao') return tx.channel;
  return tx.cardId ? 'cartao' : 'debito';
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Analisa as movimentações e devolve as sugestões de recorrência, da mais
 * confiável para a menos. `transactions` deve cobrir os últimos meses
 * (o provedor gera a janela); cada sugestão traz os meses em que a
 * cobrança apareceu, para a UI mostrar "todo mês há 6 meses".
 */
export function detectRecurrences(transactions: Transaction[]): RecurrenceSuggestion[] {
  const groups = new Map<
    string,
    { tx: Transaction; months: Set<MonthKey>; amounts: number[] }[]
  >();

  for (const tx of transactions) {
    if (tx.type !== 'DEBIT') continue; // receita não é gasto recorrente
    // Não-despesa (§8.14) não vira conta fixa sugerida: transferência
    // para si mesmo/aplicação repetida não é obrigação mensal.
    if (isNonExpenseAccountDebit(tx)) continue;
    if (tx.paymentType === 'INSTALLMENT') continue; // parcelas já têm página própria
    if (tx.isRecurring || tx.isFixed) continue; // já classificada — não é sugestão
    const key = `${normalizeDescription(tx.description)}|${channelOf(tx)}|${tx.cardId ?? ''}`;
    const bucket = groups.get(key) ?? [];
    const entry = bucket.find((e) => e.tx.description === tx.description);
    if (entry) {
      entry.months.add(tx.date.slice(0, 7));
      entry.amounts.push(tx.amount);
    } else {
      bucket.push({ tx, months: new Set([tx.date.slice(0, 7)]), amounts: [tx.amount] });
    }
    groups.set(key, bucket);
  }

  const suggestions: RecurrenceSuggestion[] = [];
  for (const bucket of groups.values()) {
    for (const { tx, months, amounts } of bucket) {
      if (months.size < MIN_OCCURRENCES) continue;
      const med = median(amounts);
      if (med <= 0) continue;
      const withinBand = amounts.filter((a) => Math.abs(a - med) / med <= AMOUNT_TOLERANCE).length;
      // Exige que quase todas as ocorrências estejam na faixa de valor.
      if (withinBand < months.size - 1) continue;
      const maxDeviation = Math.max(...amounts.map((a) => Math.abs(a - med) / med));
      const amountStable = maxDeviation <= 0.02; // valor praticamente igual
      const sortedMonths = [...months].sort();
      const confidence = Math.min(
        0.95,
        0.55 + 0.1 * Math.min(months.size - MIN_OCCURRENCES, 3) + (amountStable ? 0.1 : 0.05),
      );
      suggestions.push({
        id: `sug:${normalizeDescription(tx.description)}|${channelOf(tx)}|${tx.cardId ?? ''}`,
        description: tx.description,
        category: tx.category,
        channel: channelOf(tx),
        cardId: tx.cardId,
        amount: Math.round(med * 100) / 100,
        occurrences: months.size,
        months: sortedMonths,
        confidence: Math.round(confidence * 100) / 100,
        amountStable,
      });
    }
  }

  return suggestions.sort((a, b) => b.confidence - a.confidence || b.occurrences - a.occurrences);
}
