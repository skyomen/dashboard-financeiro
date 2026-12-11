/**
 * Máscara BRL compartilhada (rodada 3, entrega 2 — tarefa 8).
 *
 * Semântica pedida pelo Meykson: os dígitos são REAIS INTEIROS e a
 * vírgula abre os centavos — NÃO é máscara de centavos deslocando.
 *   digitar 10   → "R$ 10,00"
 *   digitar 100  → "R$ 100,00"
 *   digitar 1000 → "R$ 1.000,00"
 *   digitar 10,5 → "R$ 10,50" (centavos digitados: ,5 → ,50)
 *
 * Modelo interno ("typed"): "" | "1000" | "1000," | "1000,5" | "1000,56"
 * — parte inteira em dígitos puros + vírgula opcional + até 2 centavos.
 * A exibição é derivada do typed; a edição é calculada por diff entre a
 * exibição anterior e o valor bruto do evento (applyMoneyEdit), o que
 * cobre digitar, apagar, colar e selecionar-tudo-e-digitar sem depender
 * da posição exata do cursor no meio do texto formatado.
 *
 * parseBRLInput é a ÚNICA função de parse (antes havia cópias em
 * FixedBillSheet, CardsV2 e MovesV2): aceita "R$ 1.234,56", "1.234,56",
 * "1234,56", "1234.56", "1.234" (milhar) e "R$ 50". Valor enviado à API
 * é sempre número — nunca a string formatada.
 */

export interface MoneyTyped {
  /** Dígitos da parte inteira (sem zeros à esquerda, exceto o próprio 0). */
  int: string;
  /** null = centavos ainda não abertos; '' = vírgula digitada, sem centavos. */
  cents: string | null;
}

export const EMPTY_MONEY: MoneyTyped = { int: '', cents: null };

const MAX_INT_DIGITS = 12;

function groupInt(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Exibição formatada do modelo digitado. Vazio continua vazio. */
export function formatMoneyTyped(t: MoneyTyped): string {
  if (!t.int && t.cents === null) return '';
  const int = t.int || '0';
  const cents =
    t.cents === null || t.cents === '' ? '00' : t.cents.padEnd(2, '0').slice(0, 2);
  return `R$ ${groupInt(int)},${cents}`;
}

/** Número → exibição "R$ 1.234,56" (valor inicial vindo do banco). */
export function formatMoneyValue(value: number): string {
  if (!Number.isFinite(value)) return '';
  const centsTotal = Math.round(Math.abs(value) * 100);
  const int = String(Math.floor(centsTotal / 100));
  const cents = String(centsTotal % 100).padStart(2, '0');
  return `${value < 0 ? '-' : ''}R$ ${groupInt(int)},${cents}`;
}

/**
 * "R$ 1.234,56" / "1.234,56" / "1234,56" / "1234.56" / "1.234" / "R$ 50"
 * → número (ou NaN). Com vírgula, ponto é milhar. Sem vírgula, um ponto
 * seguido de exatamente 3 dígitos é milhar ("1.234" → 1234); senão é
 * decimal ("1234.56" → 1234.56). Regra herdada da prévia, agora única.
 */
export function parseBRLInput(raw: string): number {
  const s = raw.trim().replace(/R\$/gi, '').replace(/\s/g, '');
  if (!s) return NaN;
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  const parts = s.split('.');
  if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
    return Number(s.replace(/\./g, ''));
  }
  return Number(s);
}

/** String qualquer (exibição nossa ou valor inicial) → modelo digitado. */
export function moneyTypedFromString(raw: string): MoneyTyped {
  const value = parseBRLInput(raw);
  if (!Number.isFinite(value)) return EMPTY_MONEY;
  return moneyTypedFromValue(value);
}

/** Número → modelo digitado. Centavos zerados nascem "não abertos"
 * (cents=null), para continuar digitando reais inteiros por cima. */
export function moneyTypedFromValue(value: number): MoneyTyped {
  if (!Number.isFinite(value)) return EMPTY_MONEY;
  const centsTotal = Math.round(Math.abs(value) * 100);
  const int = String(Math.floor(centsTotal / 100)).slice(0, MAX_INT_DIGITS);
  const cents = centsTotal % 100;
  return { int, cents: cents === 0 ? null : String(cents).padStart(2, '0') };
}

/** Valor numérico do modelo digitado (NaN quando vazio). */
export function moneyTypedValue(t: MoneyTyped): number {
  if (!t.int && t.cents === null) return NaN;
  const int = Number(t.int || '0');
  const cents = t.cents ? Number(t.cents.padEnd(2, '0')) : 0;
  return int + cents / 100;
}

function normalizeInt(int: string): string {
  const trimmed = int.replace(/^0+(?=\d)/, '').slice(0, MAX_INT_DIGITS);
  return trimmed;
}

function appendDigits(t: MoneyTyped, digits: string): MoneyTyped {
  let { int, cents } = t;
  for (const d of digits) {
    if (cents === null) {
      int = normalizeInt(int + d);
    } else if (cents.length < 2) {
      cents += d;
    }
    // centavos cheios: dígito extra é ignorado (não desloca nada)
  }
  return { int, cents };
}

function backspace(t: MoneyTyped): MoneyTyped {
  if (t.cents !== null && t.cents.length > 0) {
    return { int: t.int, cents: t.cents.slice(0, -1) };
  }
  if (t.cents !== null) return { int: t.int, cents: null };
  const int = t.int.slice(0, -1);
  return { int, cents: null };
}

/**
 * Aplica uma edição do campo: `prevDisplay` é o que estava na tela,
 * `rawValue` é o e.target.value do evento. Devolve o novo modelo.
 *
 * - Digitar dígito: entra nos reais (ou nos centavos, se abertos).
 * - Digitar "," (ou "." sozinho): abre os centavos.
 * - Apagar: remove o último dígito digitado (centavos → vírgula → reais).
 * - Colar valor formatado ("1.234,56", "1234.56", "R$ 50"): parseia e
 *   substitui (ou preenche, se o campo estava vazio).
 * - Selecionar tudo e digitar/colar: substitui.
 */
export function applyMoneyEdit(
  prev: MoneyTyped,
  prevDisplay: string,
  rawValue: string,
): MoneyTyped {
  if (rawValue === prevDisplay) return prev;

  // Diff por prefixo/sufixo comuns → texto inserido e qtd. removida.
  let start = 0;
  while (
    start < prevDisplay.length &&
    start < rawValue.length &&
    prevDisplay[start] === rawValue[start]
  ) {
    start++;
  }
  let endPrev = prevDisplay.length;
  let endRaw = rawValue.length;
  while (
    endPrev > start &&
    endRaw > start &&
    prevDisplay[endPrev - 1] === rawValue[endRaw - 1]
  ) {
    endPrev--;
    endRaw--;
  }
  const inserted = rawValue.slice(start, endRaw);
  const removed = endPrev - start;

  // Colar por cima da seleção: o valor bruto é o texto colado inteiro,
  // sem o "R$ " da exibição — parseia ele todo (o diff por sufixo
  // confundiria o ",56" final com o que já estava na tela).
  if (
    inserted.length > 1 &&
    prevDisplay.includes('R$') &&
    !rawValue.includes('R$') &&
    /\d/.test(rawValue)
  ) {
    const parsed = parseBRLInput(rawValue);
    if (Number.isFinite(parsed)) return moneyTypedFromValue(parsed);
  }

  const prevEmpty = !prev.int && prev.cents === null;
  // Substituição (quase) total: colar por cima / selecionar tudo.
  const replacedAll = prevDisplay.length > 0 && removed >= prevDisplay.length - 3;

  if (inserted.length > 1 || (inserted.length === 1 && replacedAll)) {
    // Colagem ou substituição: se o texto inserido parece um valor
    // (tem R$, vírgula/ponto decimal ou vários dígitos), parseia inteiro.
    const parsed = parseBRLInput(inserted);
    if (Number.isFinite(parsed) && /\d/.test(inserted)) {
      if (prevEmpty || replacedAll || /R\$|,|\.\d/.test(inserted)) {
        return moneyTypedFromValue(parsed);
      }
      // Colar só dígitos no meio de um valor: anexa os dígitos.
      return appendDigits(prev, inserted.replace(/\D/g, ''));
    }
    const digits = inserted.replace(/\D/g, '');
    if (digits) return appendDigits(replacedAll ? EMPTY_MONEY : prev, digits);
    return prev;
  }

  if (inserted.length === 1) {
    const ch = inserted;
    const base = replacedAll ? EMPTY_MONEY : prev;
    if (/\d/.test(ch)) return appendDigits(base, ch);
    if (ch === ',' || ch === '.') {
      // Abre os centavos (se já abertos, ignora a segunda vírgula).
      if (base.cents !== null) return base;
      return { int: base.int || '0', cents: '' };
    }
    return base;
  }

  // Só remoção: um backspace por edição (selecionar tudo e apagar limpa).
  if (removed > 0) {
    if (replacedAll || rawValue.trim() === '') return EMPTY_MONEY;
    return backspace(prev);
  }
  return prev;
}
