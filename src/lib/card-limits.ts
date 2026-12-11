/**
 * Limites e ciclo do cartão conectado (rodada 3.7, tarefa 4).
 *
 * NÚMEROS REAIS que motivaram este módulo (Nubank Ultravioleta,
 * primeira conexão Open Finance do Meykson, 2026-12-11):
 *   creditLimit (limite total do banco) .... 42.500,00
 *   customizedLimitAmount (limite ajustado)  17.253,00
 *   consumido (balance / usedAmount) ....... 10.424,24
 *   disponível (availableCreditLimit) ......  6.828,76
 *   consumido + disponível = 17.253,00 = limite AJUSTADO, não o total.
 *
 * Decisão do Meykson: o detalhe mostra OS DOIS — "Limite total"
 * (creditLimit) e "Limite ajustado" (customizedLimitAmount, nome
 * exato dele). Consumido e disponível fecham com o ajustado. Sem
 * limite personalizado, mostra só o total (nenhuma linha inventada).
 * Lista, anel de limite e Home usam o limite EFETIVO (ajustado quando
 * existe, senão o total) — é o teto real de uso; usar o total faria
 * consumido+disponível não fechar e o percentual mentir.
 *
 * `Card.limit` gravado é sempre o limite efetivo. `totalLimit` e
 * `adjustedLimit` guardam os dois valores do banco para o detalhe.
 */

export interface CreditLimitInput {
  /** creditData.creditLimit — limite total/máximo do banco. */
  creditLimit?: number | null;
  /** creditData.availableCreditLimit — disponível agora. */
  availableCreditLimit?: number | null;
  /** creditData.minimumPayment — pagamento mínimo da fatura. */
  minimumPayment?: number | null;
  /** creditData.disaggregatedCreditLimits (Open Finance). */
  disaggregatedCreditLimits?: Array<{
    customizedLimitAmount?: number | null;
    usedAmount?: number | null;
    availableAmount?: number | null;
    limitAmount?: number | null;
  }> | null;
}

export interface ResolvedCardLimits {
  /** Limite efetivo (ajustado ?? total ?? usado+disponível); 0 = não informado. */
  limit: number;
  /** Limite total do banco, quando informado. */
  totalLimit?: number;
  /** Limite ajustado (personalizado pelo cliente), quando existe. */
  adjustedLimit?: number;
  /** Consumido/bloqueado agora. */
  used: number;
  /** Disponível agora (fecha: used + available = limit, a menos de centavos do banco). */
  available: number;
  minimumPayment?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pos = (n: number | null | undefined): number | undefined =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? round2(n) : undefined;
const nonNeg = (n: number | null | undefined): number | undefined =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 ? round2(n) : undefined;

/**
 * Resolve os limites a partir do creditData + saldo da conta de cartão.
 * Consumido: usedAmount da linha desagregada, senão o balance da conta.
 * Disponível: availableCreditLimit, senão availableAmount, senão
 * limite − consumido. Ajustado: customizedLimitAmount; se ele não vier
 * mas usado+disponível < total (o cliente reduziu o teto), o ajustado
 * é usado+disponível — é o teto real que fecha a conta.
 */
export function resolveCardLimits(
  credit: CreditLimitInput | null | undefined,
  balance: number | null | undefined,
): ResolvedCardLimits {
  const lines = credit?.disaggregatedCreditLimits ?? [];
  // Linha principal: a que traz customizedLimitAmount; senão a primeira
  // com valores. (Várias linhas = modalidades; a total é a que fecha.)
  const line =
    lines.find((l) => pos(l.customizedLimitAmount) !== undefined) ??
    lines.find((l) => pos(l.limitAmount) !== undefined || nonNeg(l.usedAmount) !== undefined);

  const totalLimit = pos(credit?.creditLimit) ?? pos(line?.limitAmount);
  const used = nonNeg(line?.usedAmount) ?? nonNeg(balance) ?? 0;
  const availableFromBank =
    nonNeg(credit?.availableCreditLimit) ?? nonNeg(line?.availableAmount);

  let adjustedLimit = pos(line?.customizedLimitAmount);
  if (
    adjustedLimit === undefined &&
    totalLimit !== undefined &&
    availableFromBank !== undefined &&
    round2(used + availableFromBank) < totalLimit - 0.005 &&
    used + availableFromBank > 0
  ) {
    adjustedLimit = round2(used + availableFromBank);
  }
  // Ajustado igual ao total não é "personalizado": some a linha dupla.
  if (adjustedLimit !== undefined && totalLimit !== undefined && adjustedLimit === totalLimit) {
    adjustedLimit = undefined;
  }

  const limit =
    adjustedLimit ??
    totalLimit ??
    (availableFromBank !== undefined && used + availableFromBank > 0
      ? round2(used + availableFromBank)
      : 0);
  const available =
    availableFromBank ?? (limit > 0 ? round2(limit - used) : 0);

  return {
    limit,
    totalLimit,
    adjustedLimit,
    used,
    available,
    minimumPayment: pos(credit?.minimumPayment),
  };
}

// ── Ciclo (fechamento/vencimento) derivado da conexão ──────────────────

export interface CycleBillInput {
  dueDate?: string | null; // 'YYYY-MM-DD'
  closeDate?: string | null;
}

export interface CycleTxInput {
  date: string; // 'YYYY-MM-DD'
  billForecastDate?: string | null; // 'YYYY-MM'
}

export interface DerivedCycle {
  /** Dia de fechamento 1–31; 0 = banco não informou (UI mostra honesto). */
  closeDay: number;
  /** Dia de vencimento 1–31; 0 = não informado. */
  dueDay: number;
  closeKnown: boolean;
  dueKnown: boolean;
  /** De onde veio: fatura, conta, padrão das transações ou nada. */
  source: 'bills' | 'account' | 'transactions' | 'mixed' | 'none';
}

function dayOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const d = Number(String(iso).slice(8, 10));
  return Number.isInteger(d) && d >= 1 && d <= 31 ? d : 0;
}

/** Dia mais frequente (moda); empate → o da fatura mais recente. */
function modalDay(days: number[]): number {
  const valid = days.filter((d) => d >= 1 && d <= 31);
  if (valid.length === 0) return 0;
  const counts = new Map<number, number>();
  for (const d of valid) counts.set(d, (counts.get(d) ?? 0) + 1);
  let best = valid[valid.length - 1];
  let bestCount = 0;
  for (const d of valid) {
    const c = counts.get(d) ?? 0;
    if (c >= bestCount) {
      best = d;
      bestCount = c;
    }
  }
  return best;
}

/**
 * Fechamento estimado pelo padrão das transações: a fronteira entre
 * dois meses de fatura prevista (billForecastDate). O último dia com
 * fatura M e o primeiro com fatura M+1 delimitam o fechamento; usa o
 * último dia observado de M (o fechamento é >= ele e < o próximo
 * lançamento). Só vale com pelo menos duas fronteiras coerentes
 * (mesmo dia ±2) — senão é chute e devolve 0.
 */
export function closeDayFromTransactions(txs: CycleTxInput[]): number {
  const byForecast = new Map<string, string[]>();
  for (const t of txs) {
    const f = t.billForecastDate?.slice(0, 7);
    if (!f || !/^\d{4}-\d{2}$/.test(f)) continue;
    const list = byForecast.get(f) ?? [];
    list.push(t.date.slice(0, 10));
    byForecast.set(f, list);
  }
  const months = [...byForecast.keys()].sort();
  const candidates: number[] = [];
  for (let i = 0; i + 1 < months.length; i++) {
    const cur = byForecast.get(months[i])!.sort();
    const next = byForecast.get(months[i + 1])!.sort();
    const lastCur = cur[cur.length - 1];
    const firstNext = next[0];
    if (firstNext <= lastCur) continue;
    // Fronteira dentro do mês do fechamento: último lançamento da
    // fatura M antes de virar para M+1.
    candidates.push(dayOf(lastCur));
  }
  if (candidates.length < 2) return 0;
  const mode = modalDay(candidates);
  const coherent = candidates.filter((d) => Math.abs(d - mode) <= 2);
  return coherent.length >= 2 ? mode : 0;
}

/**
 * Deriva fecha/vence SEM pedir edição manual, nesta ordem:
 *   1. faturas do banco (moda dos dias de fechamento/vencimento);
 *   2. balanceCloseDate/balanceDueDate da conta;
 *   3. padrão das transações (só fechamento, ver acima).
 * O que não vier fica 0/known=false — a UI diz "não informado pelo
 * banco" em vez de inventar um dia. Para os CÁLCULOS, quem chama usa
 * `cycleDayForCalc` (fallback documentado), nunca o 0 cru.
 */
export function deriveCycleDays(input: {
  bills?: CycleBillInput[];
  balanceCloseDate?: string | null;
  balanceDueDate?: string | null;
  transactions?: CycleTxInput[];
}): DerivedCycle {
  const bills = [...(input.bills ?? [])].sort((a, b) =>
    String(a.dueDate ?? '').localeCompare(String(b.dueDate ?? '')),
  );
  let closeDay = modalDay(bills.map((b) => dayOf(b.closeDate)));
  let dueDay = modalDay(bills.map((b) => dayOf(b.dueDate)));
  const fromBills = closeDay > 0 || dueDay > 0;
  let fromAccount = false;
  if (!closeDay) {
    closeDay = dayOf(input.balanceCloseDate);
    if (closeDay) fromAccount = true;
  }
  if (!dueDay) {
    dueDay = dayOf(input.balanceDueDate);
    if (dueDay) fromAccount = true;
  }
  let fromTx = false;
  if (!closeDay && input.transactions?.length) {
    closeDay = closeDayFromTransactions(input.transactions);
    if (closeDay) fromTx = true;
  }
  const sources = [fromBills, fromAccount, fromTx].filter(Boolean).length;
  return {
    closeDay,
    dueDay,
    closeKnown: closeDay > 0,
    dueKnown: dueDay > 0,
    source: sources === 0 ? 'none' : sources > 1 ? 'mixed' : fromBills ? 'bills' : fromAccount ? 'account' : 'transactions',
  };
}

/**
 * Dia usado nos cálculos quando o banco não informou o fechamento:
 * estimativa de 7 dias antes do vencimento (intervalo típico
 * fechamento→vencimento dos bancos brasileiros; ex.: vence dia 10 →
 * fecha ~dia 3; vence dia 5 → fecha ~dia 26 do mês anterior, que no
 * modelo é closeDay 26/dueDay 5). É SÓ para o ciclo dos cálculos
 * (fatura atual, Total a pagar) não ficar sem fronteira: a UI NÃO
 * mostra esse dia como fato — mostra "fechamento não informado pelo
 * banco" (closeDayKnown=false). Assim que uma fatura/transação revelar
 * o fechamento real, o sync grava o dia de verdade e a estimativa sai.
 * Sem vencimento também, mês-calendário (fecha 28, vence 5) como
 * último recurso documentado.
 */
export function cycleDayForCalc(closeDay: number, dueDay: number): { closeDay: number; dueDay: number } {
  const dueKnown = dueDay >= 1 && dueDay <= 31;
  const closeKnown = closeDay >= 1 && closeDay <= 31;
  if (closeKnown && dueKnown) return { closeDay, dueDay };
  if (!dueKnown && !closeKnown) return { closeDay: 28, dueDay: 5 };
  if (!dueKnown) return { closeDay, dueDay: closeDay >= 24 ? closeDay - 21 : closeDay + 7 };
  const close = dueDay > 7 ? dueDay - 7 : dueDay + 21;
  return { closeDay: Math.min(28, close), dueDay };
}

// ── Visão única de limite para lista/detalhe/anel/Home ─────────────────

export interface CardLimitView {
  /** Limite efetivo (ajustado quando existe). 0 = não informado. */
  limit: number;
  totalLimit?: number;
  adjustedLimit?: number;
  used: number;
  available: number;
  /** % consumido do limite efetivo (0 sem limite). */
  pct: number;
  hasLimit: boolean;
}

/**
 * Uma fonte só para os números de limite em todas as telas.
 * Consumido: valor do banco gravado no cartão → saldo da conta de
 * cartão conectada → fatura do mês (cartão manual, onde o "consumido"
 * é a fatura em aberto). Disponível: valor do banco → limite − usado.
 */
export function cardLimitView(input: {
  limit: number;
  totalLimit?: number;
  adjustedLimit?: number;
  usedLimit?: number;
  availableLimit?: number;
  /** Saldo da conta de cartão conectada (consumido real). */
  connectedBalance?: number;
  /** Fatura do mês (fallback do cartão manual). */
  invoiceTotal?: number;
}): CardLimitView {
  const limit = pos(input.limit) ?? 0;
  const used =
    nonNeg(input.usedLimit) ??
    nonNeg(input.connectedBalance) ??
    nonNeg(input.invoiceTotal) ??
    0;
  const available =
    nonNeg(input.availableLimit) ?? (limit > 0 ? round2(limit - used) : 0);
  return {
    limit,
    totalLimit: pos(input.totalLimit),
    adjustedLimit: pos(input.adjustedLimit),
    used: round2(used),
    available: round2(available),
    pct: limit > 0 ? Math.round((used / limit) * 100) : 0,
    hasLimit: limit > 0,
  };
}

// ── Cartão legado / estado dos limites (rodada 3.9, tarefa 2) ──────────
//
// Relato pós-§8.8: o Ultravioleta conectado mostrava "limite total não
// informado pelo banco" (duas vezes no tile) e nenhum disponível, embora
// o payload real traga creditLimit/availableCreditLimit/customized.
// O cartão tinha sido gravado ANTES da migração 20261211_connected_card
// (colunas totalLimit/adjustedLimit/usedLimit/availableLimit/bankKey
// nulas; limite efetivo possivelmente 0). A atualização automática ao
// abrir Cartões só disparava com `limit <= 0 || !bankKey`, falhava em
// silêncio (toast suprimido + item marcado como tentado para a sessão
// inteira, e o CardsV2 nunca desmonta) e a UI afirmava "não informado
// pelo banco" mesmo sem nenhum sync pós-migração ter acontecido —
// afirmação falsa: o banco informou, o app é que ainda não gravou.

export interface ConnectedCardLimitFields {
  limit: number;
  bankKey?: string;
  totalLimit?: number;
  adjustedLimit?: number;
  usedLimit?: number;
  availableLimit?: number;
  minimumPayment?: number;
  additionalLast4?: string[];
}

/**
 * O cartão conectado está incompleto e precisa de um sync para os
 * limites aparecerem? Qualquer campo novo ausente conta — não só
 * limite zerado/sem banco: cartão gravado pré-migração pode ter o
 * limite efetivo (> 0) e mesmo assim não ter total/ajustado/
 * consumido/disponível gravados. Ajustado sozinho (sem total) e
 * total sozinho (sem ajustado) são estados completos e válidos.
 */
export function connectedCardNeedsLimitSync(
  card: ConnectedCardLimitFields,
): boolean {
  return (
    !(card.limit > 0) ||
    !card.bankKey ||
    (pos(card.totalLimit) === undefined &&
      pos(card.adjustedLimit) === undefined) ||
    nonNeg(card.usedLimit) === undefined ||
    nonNeg(card.availableLimit) === undefined
  );
}

/**
 * Estado honesto dos limites de um cartão conectado para a UI:
 * - 'known': campos gravados, mostra os números;
 * - 'pending': incompleto e ainda sem sync nesta sessão — a UI diz
 *   "atualizando…", NUNCA "não informado pelo banco";
 * - 'syncing': sync em andamento;
 * - 'failed': sync tentado e falhou — diz que ainda não sincronizou
 *   e que o botão Sincronizar resolve, sem culpar o banco;
 * - 'not-informed': sync concluiu NESTA sessão e os campos continuam
 *   ausentes — só então o banco realmente não informou (uma vez só
 *   por contexto na UI).
 */
export type ConnectedLimitState =
  | 'known'
  | 'pending'
  | 'syncing'
  | 'failed'
  | 'not-informed';

export function connectedLimitState(input: {
  needsSync: boolean;
  syncing: boolean;
  syncFailed: boolean;
  syncedThisSession: boolean;
}): ConnectedLimitState {
  if (!input.needsSync) return 'known';
  if (input.syncing) return 'syncing';
  if (input.syncFailed) return 'failed';
  if (input.syncedThisSession) return 'not-informed';
  return 'pending';
}

/** O payload do banco informou limites neste sync? */
export function creditDataInformedLimits(
  credit: CreditLimitInput | null | undefined,
): boolean {
  if (!credit) return false;
  if (pos(credit.creditLimit) !== undefined) return true;
  if (nonNeg(credit.availableCreditLimit) !== undefined) return true;
  return (credit.disaggregatedCreditLimits ?? []).some(
    (l) =>
      pos(l.customizedLimitAmount) !== undefined ||
      pos(l.limitAmount) !== undefined ||
      nonNeg(l.usedAmount) !== undefined ||
      nonNeg(l.availableAmount) !== undefined,
  );
}

/**
 * Funde os limites recém-mapeados com os já gravados.
 * - Banco informou limites: vale o payload como veio — inclusive
 *   ajustado que sumiu (cliente desfez a personalização) e mínimo/
 *   adicionais novos. Preservar o ajustado antigo aqui faria o
 *   número mentir para sempre.
 * - Banco silenciou (sem creditData/limites neste sync): preserva
 *   TUDO o que já estava gravado — um sync sem limites nunca apaga
 *   total/ajustado/consumido/disponível/mínimo/adicionais conhecidos
 *   (antes, consumido/disponível eram sobrescritos com 0 e o
 *   mínimo/adicionais com null).
 */
export function mergeSyncedCardLimits(
  base: ConnectedCardLimitFields,
  prev: ConnectedCardLimitFields | undefined,
  bankInformedLimits: boolean,
): ConnectedCardLimitFields {
  if (bankInformedLimits || !prev) {
    // Payload informou limites mas não fechou um efetivo > 0 (só
    // consumido, p.ex.): o efetivo já gravado continua valendo.
    return {
      ...base,
      limit: base.limit > 0 ? base.limit : prev?.limit ?? base.limit,
    };
  }
  return {
    limit: prev.limit > 0 ? prev.limit : base.limit,
    bankKey: base.bankKey ?? prev.bankKey,
    totalLimit: prev.totalLimit ?? base.totalLimit,
    adjustedLimit: prev.adjustedLimit ?? base.adjustedLimit,
    usedLimit: prev.usedLimit ?? base.usedLimit,
    availableLimit: prev.availableLimit ?? base.availableLimit,
    minimumPayment: prev.minimumPayment ?? base.minimumPayment,
    additionalLast4: prev.additionalLast4 ?? base.additionalLast4,
  };
}
