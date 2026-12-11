/**
 * Decisões puras de performance percebida (§8.17) — sem rede, sem
 * React: o shell usa, os testes puros provam.
 *
 * Contexto: bootstrap levava 10–12s em produção (18 consultas
 * seriais na conexão única + região distante do banco). A tela nunca
 * pode esperar isso para trocar de página/mês nem para refletir uma
 * edição: cache fresco não revalida, edição entra na lista na hora
 * (otimista) e a gravação/revalidação correm em segundo plano, com
 * rollback completo se o servidor recusar.
 */
import type { Transaction } from '@/lib/types';

/** Cache de bootstrap considerado fresco: trocar de mês/aba dentro
 * dessa janela não dispara rede nenhuma (o auto-sync e o
 * pull-to-refresh continuam forçando quando importa). */
export const BOOTSTRAP_CACHE_TTL_MS = 45_000;

export function isBootstrapCacheFresh(
  cachedAtMs: number | undefined,
  nowMs: number,
  force?: boolean,
): boolean {
  if (force || cachedAtMs === undefined) return false;
  return nowMs - cachedAtMs < BOOTSTRAP_CACHE_TTL_MS;
}

/**
 * Aplica a edição otimista na lista do mês exibido: substitui o
 * lançamento pela versão editada; se a edição moveu a data para
 * outro mês, ele sai da lista deste mês (o mês de destino é
 * invalidado e revalidado — nunca aparece duplicado nem some sem
 * destino). Ordenação data desc, como o restante do app.
 */
export function applyOptimisticTx(
  list: Transaction[],
  edited: Transaction,
  displayedMonth: string,
): Transaction[] {
  const without = list.filter((t) => t.id !== edited.id);
  if (edited.date.slice(0, 7) !== displayedMonth) return without;
  return [edited, ...without].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.description.localeCompare(b.description, 'pt-BR'),
  );
}

/** Rollback da edição otimista: a lista volta a ser exatamente a de
 * antes (mesma referência — nada foi gravado no servidor). */
export function rollbackOptimisticTx<T>(previous: T): T {
  return previous;
}

/** Iguais pendentes que a categorização deve tirar da fila junto
 * (mesma descrição normalizada) — estimativa otimista; o servidor
 * confirma e a revalidação ao fechar a revisão reconcilia. */
export function pendingEqualsCount(
  pending: Transaction[],
  txId: string,
  normalizedKey: string,
  normalize: (description: string) => string,
): number {
  if (!normalizedKey) return 0;
  return pending.filter(
    (t) => t.id !== txId && normalize(t.description) === normalizedKey,
  ).length;
}
