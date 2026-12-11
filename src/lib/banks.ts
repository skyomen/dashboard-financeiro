/**
 * Identificação automática do banco (rodada 3.7, tarefa 5 — 2026-12-11).
 *
 * O primeiro cartão conectado chegou como name "ultraviolet-black",
 * gradient "default", sem logo: o sync não identificava a instituição.
 * Este módulo é a fonte única da identidade visual dos bancos:
 *
 *   identificação (nesta ordem de confiança)
 *     1. código de compensação (bankData.transferNumber / bank code);
 *     2. nome/marketingName da instituição (conta ou conector);
 *     3. nome do cartão (ex.: "ultraviolet-black" → Nubank Ultravioleta).
 *
 * Cada banco tem cor/gradiente próprios e um logo: PNG oficial já
 * embutido no app (nubank, btg, xp, itau — ver cardLogosData.ts) ou
 * wordmark/monograma desenhado em texto/SVG com a cor da marca (sem
 * hotlink externo: egress/CSP e logo errado são piores que monograma
 * fiel). Banco desconhecido → null: a UI usa a skin padrão e o nome
 * como veio, nunca um logo inventado.
 *
 * Módulo puro (cliente e servidor): o sync grava `bankKey`/`bankName`/
 * `gradient` no cartão e na conta; a UI também resolve na apresentação
 * (cartões sincronizados antes desta rodada ganham cor/logo sem
 * precisar reconectar).
 */

export interface BankIdentity {
  /** Chave estável: também é o valor gravado em Card.gradient/bankKey. */
  key: string;
  /** Nome de exibição curto (ex.: "Nubank", "Banco do Brasil"). */
  name: string;
  /** Códigos de compensação (3 dígitos, com zeros à esquerda). */
  codes: string[];
  /** Padrões de nome da instituição/cartão (texto normalizado). */
  patterns: RegExp[];
  /** Gradiente do cartão: [início, meio, fim] ou [início, fim]. */
  gradient: string[];
  /** Cor da marca (monograma, detalhes). */
  brandColor: string;
  /** Texto do wordmark/monograma quando não há PNG oficial no app. */
  wordmark: string;
  /** true quando há PNG oficial em cardLogosData.ts para esta chave. */
  hasLogoAsset?: boolean;
  /** Filtro CSS para o PNG ficar legível sobre o gradiente. */
  logoFilter?: string;
  /** Cor do wordmark quando o gradiente é claro (BB, Will). */
  wordmarkColor?: string;
}

const B = (
  key: string,
  name: string,
  codes: string[],
  patterns: RegExp[],
  gradient: string[],
  brandColor: string,
  wordmark: string,
  extra?: Partial<BankIdentity>,
): BankIdentity => ({ key, name, codes, patterns, gradient, brandColor, wordmark, ...extra });

export const BANKS: BankIdentity[] = [
  B('nubank', 'Nubank', ['260'], [/\bnubank\b/, /\bnu pagamentos\b/, /ultraviolet/, /ultravioleta/],
    ['#9c4dff', '#820ad1', '#5b0a99'], '#820ad1', 'nu',
    { hasLogoAsset: true, logoFilter: 'brightness(0) invert(1)' }),
  B('itau', 'Itaú', ['341'], [/\bitau\b/, /\bclick\b.*\bitau\b/],
    ['#f58220', '#ec7000', '#c85a00'], '#ec7000', 'itaú',
    { hasLogoAsset: true }),
  B('bradesco', 'Bradesco', ['237'], [/\bbradesco\b/],
    ['#e01e37', '#cc092f', '#8f0620'], '#cc092f', 'bradesco'),
  B('bb', 'Banco do Brasil', ['001'], [/banco do brasil/, /\bbb\b.*\bconta\b/],
    ['#f7d117', '#e8b90a', '#c79a00'], '#0038a8', 'bb', { wordmarkColor: '#0038a8' }),
  B('santander', 'Santander', ['033'], [/\bsantander\b/],
    ['#f03a3a', '#ec0000', '#b30000'], '#ec0000', 'Santander'),
  B('caixa', 'Caixa', ['104'], [/caixa economica/, /\bcaixa\b/],
    ['#1d7fc4', '#005ca9', '#003f75'], '#f39200', 'CAIXA'),
  B('inter', 'Inter', ['077'], [/banco inter/, /\binter\b/],
    ['#ff8a3d', '#ff7a00', '#e05f00'], '#ff7a00', 'inter'),
  B('c6', 'C6 Bank', ['336'], [/\bc6\b/, /c6 bank/],
    ['#3a3f46', '#1c1e22', '#0c0d0f'], '#ffe45c', 'C6'),
  B('btg', 'BTG Pactual', ['208'], [/\bbtg\b/],
    ['#16233d', '#24365c', '#111b30'], '#5b8def', 'BTG',
    { hasLogoAsset: true }),
  B('xp', 'XP', ['348'], [/\bxp\b/, /xp investimentos/],
    ['#2a2620', '#3d382e', '#201d18'], '#ffc709', 'xp',
    { hasLogoAsset: true, logoFilter: 'invert(1)' }),
  B('picpay', 'PicPay', ['380'], [/\bpicpay\b/],
    ['#21c25e', '#11a34a', '#0b7a36'], '#21c25e', 'PicPay'),
  B('mercadopago', 'Mercado Pago', ['323'], [/mercado pago/, /mercado livre/],
    ['#2fb7ec', '#009ee3', '#0077b6'], '#ffe600', 'mercado pago'),
  B('sicoob', 'Sicoob', ['756'], [/\bsicoob\b/],
    ['#00a99d', '#007a70', '#00554e'], '#00a99d', 'sicoob'),
  B('sicredi', 'Sicredi', ['748'], [/\bsicredi\b/],
    ['#4cb050', '#3a9139', '#276b26'], '#4cb050', 'sicredi'),
  B('original', 'Original', ['212'], [/banco original/, /\boriginal\b/],
    ['#00c853', '#00a344', '#007a33'], '#00c853', 'original'),
  B('safra', 'Safra', ['422'], [/\bsafra\b/],
    ['#1b2a4a', '#12203c', '#0a1526'], '#c9a227', 'SAFRA'),
  B('banrisul', 'Banrisul', ['041'], [/\bbanrisul\b/],
    ['#2e7fc2', '#0066b3', '#004a82'], '#0066b3', 'banrisul'),
  B('pagbank', 'PagBank', ['290'], [/\bpagbank\b/, /pagseguro/],
    ['#00bfa5', '#00a68c', '#007a66'], '#00bfa5', 'PagBank'),
  B('neon', 'Neon', ['536'], [/\bneon\b/],
    ['#00d2c6', '#00b8a9', '#008f83'], '#00d2c6', 'neon'),
  B('will', 'Will Bank', ['280'], [/will bank/, /\bwill\b/],
    ['#ffe45c', '#ffd60a', '#e0b800'], '#111111', 'will', { wordmarkColor: '#111111' }),
];

/**
 * Skin especial do Nubank Ultravioleta: ROXO ESCURO COM DEGRADÊ,
 * fiel ao cartão físico (correção do Meykson, rodada 3.8) — não é
 * preto e é bem mais escuro que o roxo do Nubank comum
 * (#9c4dff → #820ad1 → #5b0a99). O logo branco do Nubank mantém
 * contraste alto sobre o stop mais claro (#5e1a96).
 */
export const ULTRAVIOLET_GRADIENT = ['#5e1a96', '#38105f', '#1c0533'];

const byKey = new Map(BANKS.map((b) => [b.key, b]));
const byCode = new Map<string, BankIdentity>();
for (const b of BANKS) for (const c of b.codes) byCode.set(c, b);

export function bankByKey(key: string | undefined | null): BankIdentity | null {
  if (!key) return null;
  if (key === 'nubank-ultraviolet') return byKey.get('nubank') ?? null;
  return byKey.get(key) ?? null;
}

/** Normaliza para comparação: minúsculas, sem acento, separadores → espaço. */
export function normalizeBankText(s: string | undefined | null): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-_/·.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Código de compensação a partir do transferNumber. Formatos reais:
 * "260", "0260", "260/0001/123456-7", "Banco 260 - agência...". Só
 * aceita o código quando ele aparece como primeiro bloco numérico de
 * 3–4 dígitos (evita casar número de conta/agência por engano).
 */
export function bankCodeFromTransferNumber(
  transferNumber: string | undefined | null,
): string | null {
  if (!transferNumber) return null;
  const m = String(transferNumber).trim().match(/^(?:banco\s*)?0*(\d{3})\b/i);
  if (!m) return null;
  const code = m[1].padStart(3, '0');
  return byCode.has(code) ? code : null;
}

export interface BankIdentificationInput {
  /** bankData.transferNumber ou código já extraído. */
  transferNumber?: string | null;
  bankCode?: string | null;
  /** Nome da instituição (conta/marketingName/conector). */
  institutionName?: string | null;
  marketingName?: string | null;
  connectorName?: string | null;
  /** Nome do cartão como veio (ex.: "ultraviolet-black"). */
  cardName?: string | null;
}

/**
 * Identifica o banco na ordem de confiança: código → instituição →
 * nome do cartão. Devolve null para desconhecido (fallback elegante,
 * sem logo errado).
 */
export function identifyBank(input: BankIdentificationInput): BankIdentity | null {
  const code =
    bankCodeFromTransferNumber(input.transferNumber) ??
    (input.bankCode ? bankCodeFromTransferNumber(input.bankCode) : null);
  if (code) return byCode.get(code) ?? null;

  const institutionTexts = [input.institutionName, input.marketingName, input.connectorName]
    .map(normalizeBankText)
    .filter(Boolean);
  for (const text of institutionTexts) {
    const hit = BANKS.find((b) => b.patterns.some((p) => p.test(text)));
    if (hit) return hit;
  }

  const cardText = normalizeBankText(input.cardName);
  if (cardText) {
    const hit = BANKS.find((b) => b.patterns.some((p) => p.test(cardText)));
    if (hit) return hit;
  }
  return null;
}

/** true quando nome/variant nomeiam o Ultravioleta (EN ou PT). */
export function isUltraviolet(cardName: string | undefined | null, variant?: string | null): boolean {
  const t = normalizeBankText(`${cardName ?? ''} ${variant ?? ''}`);
  return /ultravioleta?/.test(t);
}

/**
 * true quando o cartão conectado é o Nubank Ultravioleta. Sinais, em
 * conjunto: banco identificado como Nubank (código 260 / Nu
 * Pagamentos) E (nome "ultraviolet-black"/"Ultravioleta" OU nível
 * BLACK na variant — o Ultravioleta é o cartão Black do Nubank; o
 * comum é Gold/Platinum). Nome que diz Platinum/Gold explicitamente
 * vence um "Black" contraditório. Black de outro banco NÃO vira
 * Ultravioleta: sem banco Nubank, false.
 */
export function isNubankUltraviolet(
  bank: BankIdentity | null | undefined,
  cardName: string | undefined | null,
  variant?: string | null,
): boolean {
  if (bank?.key !== 'nubank') return false;
  if (isUltraviolet(cardName, variant)) return true;
  const name = normalizeBankText(cardName);
  if (/\b(platinum|platina|gold|ouro)\b/.test(name)) return false;
  return /\bblack\b/.test(normalizeBankText(variant));
}

/**
 * Nome de exibição do cartão conectado. "ultraviolet-black" vira
 * "Nubank Ultravioleta"; nome já legível do banco é mantido; slug sem
 * banco conhecido é só "embelezado" (hífens → espaços, capitalizado),
 * nunca inventa instituição.
 */
export function connectedCardDisplayName(
  rawName: string,
  bank: BankIdentity | null,
  variant?: string | null,
): string {
  const raw = (rawName ?? '').trim();
  if (isNubankUltraviolet(bank, raw, variant)) return 'Nubank Ultravioleta';
  const norm = normalizeBankText(raw);
  if (bank) {
    // Nome cru já traz o banco de forma legível ("Nubank", "Itaú Click"):
    // mantém como veio. Slug técnico ("credit card", "cartao black")
    // ou nome de instituição longo vira o nome curto do banco.
    const bankNorm = normalizeBankText(bank.name);
    const looksTechnical =
      !raw ||
      /^(credit card|cartao|card|conta)\b/.test(norm) ||
      raw.length > 34 ||
      /s\.?a\.?|instituicao de pagamento|banco multiplo/.test(norm);
    if (!looksTechnical && norm.includes(bankNorm.split(' ')[0])) return raw;
    if (looksTechnical) return bank.name;
    return raw;
  }
  if (!raw) return 'Cartão';
  if (/[-_]/.test(raw) && !/\s/.test(raw)) {
    return raw
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return raw;
}

/**
 * Nome de exibição da conta conectada: "Nu Pagamentos S.A. - Instituição
 * de Pagamento (Conta Pré-paga)" vira "Nubank"; sem banco identificado,
 * mantém o nome como veio (truncamento é papel da UI).
 */
export function connectedAccountDisplayName(
  rawName: string,
  bank: BankIdentity | null,
): string {
  if (bank) return bank.name;
  return (rawName ?? '').trim() || 'Conta';
}

/** Gradiente CSS da skin do cartão (mini e grande usam o mesmo). */
export function bankGradientCss(bank: BankIdentity | null, ultraviolet = false): string {
  const stops = ultraviolet ? ULTRAVIOLET_GRADIENT : bank?.gradient;
  if (!stops) return 'linear-gradient(135deg,#273449,#3a4a63 60%,#1a2436)';
  if (stops.length === 2) return `linear-gradient(135deg,${stops[0]},${stops[1]})`;
  return `linear-gradient(135deg,${stops[0]},${stops[1]} 55%,${stops[2]})`;
}

/** Gradientes legados de cor manual (cartão manual: escolha do usuário). */
export const LEGACY_GRADIENT_CSS: Record<string, string> = {
  nubank: 'linear-gradient(135deg,#9c4dff,#820ad1 55%,#5b0a99)',
  btg: 'linear-gradient(135deg,#3a3f46,#101216)',
  xp: 'linear-gradient(120deg,#e61e49,#8a3ffc 60%,#494fdf)',
  itau: 'linear-gradient(135deg,#2b4bff,#131fef)',
  default: 'linear-gradient(135deg,#0ea47a,#075e4a)',
};
