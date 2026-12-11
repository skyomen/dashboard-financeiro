/**
 * Sincronização automática ao abrir (§8.15 + §8.16) — decisão pura,
 * sem rede.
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
 *
 * §8.16 — por que o auto-sync disparava e mesmo assim não atualizava
 * (logs de produção, 11/dez 19:19–19:22 -03): o POST /api/pluggy/sync
 * morreu às 19:20:33 na conferência de sessão com P2024 ("Timed out
 * fetching a new connection from the connection pool", pool_timeout
 * 20, connection_limit 1) concorrendo com o bootstrap (~10s) na
 * conexão única do Supabase free tier — e a tentativa ficava marcada
 * como consumida, bloqueando retry por 15 min na mesma sessão. A
 * correção, sem aumentar connection_limit:
 *   1. o shell sequencia: auto-sync só começa depois que o bootstrap
 *      em voo assenta (nunca dois pedidos pesados disputando a
 *      conexão única);
 *   2. falha transitória (rede, 408/429/5xx — inclui o 503 que a rota
 *      devolve em timeout de pool) repete com backoff dentro do
 *      próprio sync (syncPluggyItem), valendo para auto-sync e para
 *      os botões manuais; o sync é idempotente (upserts), repetir é
 *      seguro;
 *   3. falha transitória NÃO consome a janela de 15 min: só um
 *      cooldown curto (60s) contra martelar a cada troca de aba —
 *      reabrir/trocar de tela depois dele tenta de novo. Sucesso e
 *      falha não-transitória consomem a janela normalmente.
 * Retry de leitura dentro do requireSession foi descartado: o
 * pool_timeout já esperou 20s na fila; repetir no servidor só
 * seguraria a função por mais 20–40s. Quem repete é o cliente, já
 * sem o bootstrap concorrendo.
 *
 * Atualização forçada na fonte (§8.16): o SDK expõe updateItem
 * (PATCH /items/:id), MAS a conexão do usuário é o conector
 * MeuPluggy (plano gratuito) e a documentação oficial da Pluggy diz
 * que o item proxy do MeuPluggy "não pode ser atualizado
 * manualmente" / "sem atualização/PATCH" — ele reflete o item
 * original, que atualiza automaticamente a cada 24h, grátis
 * (https://docs.pluggy.ai/pt/docs/connections/item). Disparar PATCH
 * aqui só geraria erro; por isso o sync continua sendo GETs do que
 * a fonte já coletou, e a tela diz honestamente de quando é o
 * número (rótulo abaixo, com a hora da coleta na fonte quando o
 * sync a conhece — sourceUpdatedAt).
 */

export interface ConnectionSyncState {
  itemId: string;
  status: string;
  /** ISO da última sincronização bem-sucedida; ausente = nunca. */
  lastSyncAt?: string | null;
}

/** Janela de frescor: sync com menos de 15 min não repete ao abrir. */
export const AUTO_SYNC_STALE_MS = 15 * 60 * 1000;

/**
 * Cooldown após falha TRANSITÓRIA (§8.16): a tentativa não é
 * consumida — só evita repetir a cada troca de aba dentro de 60s.
 */
export const AUTO_SYNC_TRANSIENT_COOLDOWN_MS = 60 * 1000;

export type AutoSyncAttemptOutcome = 'success' | 'permanent' | 'transient';

export interface AutoSyncAttempt {
  atMs: number;
  outcome: AutoSyncAttemptOutcome;
}

function parseTime(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * A tentativa anterior ainda bloqueia um novo auto-sync? Número puro
 * = formato antigo (tentativa consumida, janela cheia). Falha
 * transitória bloqueia só pelo cooldown curto.
 */
export function attemptBlocksAutoSync(
  attempt: number | AutoSyncAttempt | undefined,
  nowMs: number,
): boolean {
  if (attempt === undefined) return false;
  const atMs = typeof attempt === 'number' ? attempt : attempt.atMs;
  const windowMs =
    typeof attempt !== 'number' && attempt.outcome === 'transient'
      ? AUTO_SYNC_TRANSIENT_COOLDOWN_MS
      : AUTO_SYNC_STALE_MS;
  return nowMs - atMs < windowMs;
}

/** A conexão está desatualizada o bastante para sincronizar ao abrir? */
export function connectionNeedsAutoSync(
  conn: ConnectionSyncState,
  nowMs: number,
  lastAttempt?: number | AutoSyncAttempt,
): boolean {
  if (conn.status !== 'ACTIVE') return false;
  if (attemptBlocksAutoSync(lastAttempt, nowMs)) return false;
  const last = parseTime(conn.lastSyncAt);
  if (last === null) return true;
  return nowMs - last >= AUTO_SYNC_STALE_MS;
}

/**
 * Ids das conexões que devem sincronizar agora, na ordem recebida,
 * sem duplicar. `attempts` guarda a última tentativa por conexão
 * nesta sessão (sucesso atualiza lastSyncAt no refresh; falha
 * transitória só esfria 60s — ver §8.16 no topo).
 */
export function staleConnectionIds(
  connections: ConnectionSyncState[],
  nowMs: number,
  attempts: ReadonlyMap<string, number | AutoSyncAttempt>,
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

/* ── Retry de falha transitória (§8.16) ──────────────────────────────
 * Status HTTP que merece repetir: rede sem resposta (undefined),
 * timeout, rate limit e 5xx (inclui o 503 de pool da rota de sync e
 * o 503 do requireSession). 4xx de verdade (401 sessão, 400, 404)
 * não repete: repetir não muda a resposta e só gasta a conexão
 * única. Máximo de 3 tentativas no total, backoff 2,5s → 6s: o
 * bootstrap concorrente (~10s) já assentou quando a 2ª/3ª tenta. */
export const SYNC_MAX_ATTEMPTS = 3;
export const SYNC_RETRY_DELAYS_MS = [2500, 6000] as const;

export function isTransientSyncStatus(status: number | undefined): boolean {
  if (status === undefined) return true; // rede: sem resposta
  return status === 408 || status === 429 || status >= 500;
}

/**
 * Deve repetir depois da tentativa `attemptIndex` (0-based) que
 * falhou com `status`? Devolve o atraso antes da próxima tentativa,
 * ou null para desistir.
 */
export function syncRetryDelayMs(
  status: number | undefined,
  attemptIndex: number,
): number | null {
  if (!isTransientSyncStatus(status)) return null;
  if (attemptIndex >= SYNC_MAX_ATTEMPTS - 1) return null;
  return SYNC_RETRY_DELAYS_MS[attemptIndex] ?? null;
}

/**
 * Se mesmo as repetições internas falharem de forma transitória
 * (servidor/banco fora por mais de ~30s), o shell agenda UMA nova
 * tentativa depois do cooldown — no máximo 3 agendadas seguidas.
 * Não é polling: esgotadas, só reabrir o app/trocar de tela tenta de
 * novo. Sucesso zera a contagem.
 */
export const AUTO_SYNC_MAX_SCHEDULED_RETRIES = 3;
export const AUTO_SYNC_SCHEDULED_RETRY_DELAY_MS =
  AUTO_SYNC_TRANSIENT_COOLDOWN_MS + 5000;

export function shouldScheduleAutoSyncRetry(
  consecutiveTransientFailures: number,
): boolean {
  return (
    consecutiveTransientFailures > 0 &&
    consecutiveTransientFailures <= AUTO_SYNC_MAX_SCHEDULED_RETRIES
  );
}

/** Classifica o desfecho final de um sync para a janela do auto-sync. */
export function syncAttemptOutcome(
  ok: boolean,
  status: number | undefined,
): AutoSyncAttemptOutcome {
  if (ok) return 'success';
  return isTransientSyncStatus(status) ? 'transient' : 'permanent';
}

/* ── Rótulo honesto de atualização (Home + Movimentações) ────────────
 * O número na tela sempre diz de quando é:
 *   - sincronizando: "Sincronizando com o banco…";
 *   - com a hora da coleta na FONTE conhecida (sourceUpdatedAt, do
 *     item — no MeuPluggy a fonte coleta 1×/24h): "Dados do banco de
 *     HH:MM" (+ "de dd/mm" quando não é hoje) — é de quando o número
 *     realmente é, não de quando copiamos;
 *   - sem ela (antes do primeiro sync da sessão): "Atualizado às
 *     HH:MM" da última sincronização gravada; em falha, "Última
 *     atualização às HH:MM" — número velho nunca se apresenta como
 *     atual;
 *   - nunca sincronizou: "Ainda não sincronizado";
 *   - sem conexão: null (nenhum rótulo).
 * `formatTime`/`formatDay` são injetados para a decisão ser pura e
 * testável sem fuso; a tela passa os formatadores pt-BR locais. */
export interface SyncLabelState {
  syncing: boolean;
  failed: boolean;
  lastSyncAt: string | null;
  /** ISO da última coleta na fonte, quando o sync a informou. */
  sourceUpdatedAt?: string | null;
  hasConnection: boolean;
}

export function syncStatusLabel(
  state: SyncLabelState,
  formatTime: (iso: string) => string,
  formatDay: (iso: string) => string,
  nowMs: number,
): string | null {
  if (!state.hasConnection) return null;
  if (state.syncing) return 'Sincronizando com o banco…';
  const source = parseTime(state.sourceUpdatedAt);
  if (source !== null && state.sourceUpdatedAt) {
    const sameDay =
      new Date(source).toDateString() === new Date(nowMs).toDateString();
    const when = sameDay
      ? `às ${formatTime(state.sourceUpdatedAt)}`
      : `de ${formatDay(state.sourceUpdatedAt)} às ${formatTime(state.sourceUpdatedAt)}`;
    return state.failed
      ? `Últimos dados do banco ${when}`
      : `Dados do banco ${when}`;
  }
  if (state.lastSyncAt && parseTime(state.lastSyncAt) !== null) {
    return `${state.failed ? 'Última atualização' : 'Atualizado'} às ${formatTime(state.lastSyncAt)}`;
  }
  return 'Ainda não sincronizado';
}
