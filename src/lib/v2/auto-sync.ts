/**
 * Sincronização automática ao abrir (§8.15) — decisão pura, sem rede.
 *
 * Diagnóstico com dados reais (11/dez/2026): a fatura atual no app
 * estava R$ 4.745,10 e a do banco R$ 4.899,66. A reconciliação
 * lançamento a lançamento mostrou que o motor estava exato sobre o
 * que estava gravado (débitos com forecast da fatura atual somando
 * R$ 4.745,10, nenhum sem forecast, nenhum estorno além do pagamento
 * recebido) — faltavam R$ 154,56 de lançamentos posteriores ao último
 * sync (15:22) que ainda não tinham entrado. Abrir Cartões só
 * sincronizava quando faltava limite gravado, e Movimentações nunca
 * sincronizava: o número velho ficava na tela como se fosse o atual.
 *
 * Regra genérica (qualquer banco/cartão): ao abrir o app, Cartões ou
 * Movimentações, conexão ativa cuja última sincronização tem 15 min
 * ou mais (ou nunca sincronizou) sincroniza uma vez, sem reconectar
 * e sem polling. Tentativa recente (sucesso ou falha) não repete
 * dentro da janela — reabrir depois dela tenta de novo. Conexão
 * inativa/com erro de login não sincroniza sozinha: quem resolve é
 * o fluxo de conexão, nunca um loop silencioso.
 */

export interface ConnectionSyncState {
  itemId: string;
  status: string;
  /** ISO da última sincronização bem-sucedida; ausente = nunca. */
  lastSyncAt?: string | null;
}

/** Janela de frescor: sync com menos de 15 min não repete ao abrir. */
export const AUTO_SYNC_STALE_MS = 15 * 60 * 1000;

function parseTime(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

/** A conexão está desatualizada o bastante para sincronizar ao abrir? */
export function connectionNeedsAutoSync(
  conn: ConnectionSyncState,
  nowMs: number,
  lastAttemptMs?: number,
): boolean {
  if (conn.status !== 'ACTIVE') return false;
  if (
    lastAttemptMs !== undefined &&
    nowMs - lastAttemptMs < AUTO_SYNC_STALE_MS
  ) {
    return false;
  }
  const last = parseTime(conn.lastSyncAt);
  if (last === null) return true;
  return nowMs - last >= AUTO_SYNC_STALE_MS;
}

/**
 * Ids das conexões que devem sincronizar agora, na ordem recebida,
 * sem duplicar. `attempts` guarda o instante da última tentativa por
 * conexão nesta sessão (sucesso atualiza lastSyncAt no refresh; a
 * tentativa evita repetir falha a cada abertura dentro da janela).
 */
export function staleConnectionIds(
  connections: ConnectionSyncState[],
  nowMs: number,
  attempts: ReadonlyMap<string, number>,
): string[] {
  const out: string[] = [];
  for (const conn of connections) {
    if (!conn.itemId || out.includes(conn.itemId)) continue;
    if (connectionNeedsAutoSync(conn, nowMs, attempts.get(conn.itemId))) {
      out.push(conn.itemId);
    }
  }
  return out;
}

/** Instante da sincronização mais recente entre as conexões (ISO). */
export function latestSyncAt(
  connections: ConnectionSyncState[],
): string | null {
  let best: number | null = null;
  let bestIso: string | null = null;
  for (const conn of connections) {
    const t = parseTime(conn.lastSyncAt);
    if (t !== null && (best === null || t > best)) {
      best = t;
      bestIso = conn.lastSyncAt ?? null;
    }
  }
  return bestIso;
}
