/**
 * Posições de investimento (tarefa 11) — funções puras compartilhadas
 * pelo sync (mapper), pelo provedor (bootstrap enxuto) e pela tela de
 * Patrimônio/Investimentos. Nenhum número é inventado aqui: o que o
 * banco não informou, a tela omite.
 *
 * Regras (documentadas também em docs/data-model.md):
 * - Só posição ACTIVE com saldo > 0 em BRL conta no patrimônio e
 *   aparece na lista. TOTAL_WITHDRAWAL (resgatada) e ACTIVE zerada
 *   são histórico — fora de lista, total e contagem.
 * - O saldo que conta é `balance` (valor real atual da posição, como
 *   a API define). `amount` é o bruto pré-impostos e serve para o
 *   rendimento bruto; `amountWithdrawal` é o líquido de saque.
 * - Rendimento exibido: bruto derivado `amount − amountOriginal`
 *   quando os dois vêm; senão `amountProfit` como o banco informou;
 *   sem nenhum dos dois, omite. (Se amountProfit vier divergente do
 *   derivado, vale o derivado — ele fecha com aplicado/bruto na tela;
 *   impostos vão mostrados à parte, então bruto − impostos ≈ líquido
 *   continua conferível.)
 * - Sem dupla contagem: o `automaticallyInvestedBalance` de uma conta
 *   bancária já está dentro do saldo da própria conta — nunca é somado
 *   de novo nem vira posição. Posições (CDB etc.) são separadas e
 *   somam como investimentos. Conta INVESTMENT conectada e posições
 *   do MESMO item não dobram: havendo posição contável do item, as
 *   posições substituem o saldo da conta de investimento daquele item
 *   (a conta é o invólucro; as posições são o conteúdo). Item sem
 *   posição contável mantém o saldo da conta, como antes.
 */
import type { InvestmentPosition } from '@/lib/types';

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Posição que conta no patrimônio e aparece na lista. */
export function isCountablePosition(p: InvestmentPosition): boolean {
  return (
    p.status === 'ACTIVE' &&
    Number.isFinite(p.balance) &&
    p.balance > 0 &&
    (p.currencyCode || 'BRL') === 'BRL'
  );
}

/** Só as contáveis, da maior para a menor (ordem da lista e do payload). */
export function countablePositions(positions: InvestmentPosition[]): InvestmentPosition[] {
  return positions
    .filter(isCountablePosition)
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Total das posições contáveis (soma dos saldos atuais). */
export function positionsTotal(positions: InvestmentPosition[]): number {
  return round2(countablePositions(positions).reduce((s, p) => s + p.balance, 0));
}

/**
 * Itens que já têm posição contável — a conta INVESTMENT desses itens
 * não entra no total (as posições substituem o saldo dela).
 */
export function itemsWithCountablePositions(positions: InvestmentPosition[]): Set<string> {
  const items = new Set<string>();
  for (const p of positions) {
    if (p.itemId && isCountablePosition(p)) items.add(p.itemId);
  }
  return items;
}

// ── Nome curto ──────────────────────────────────────────────────────────

const SUBTYPE_LABEL: Record<string, string> = {
  CDB: 'CDB',
  LCI: 'LCI',
  LCA: 'LCA',
  CRI: 'CRI',
  CRA: 'CRA',
  LC: 'LC',
  TREASURY: 'Tesouro',
  DEBENTURES: 'Debênture',
  CORPORATE_DEBT: 'Renda fixa',
  INVESTMENT_FUND: 'Fundo',
  MULTIMARKET_FUND: 'Fundo multimercado',
  FIXED_INCOME_FUND: 'Fundo de renda fixa',
  STOCK_FUND: 'Fundo de ações',
  ETF_FUND: 'Fundo ETF',
  OFFSHORE_FUND: 'Fundo offshore',
  FIP_FUND: 'FIP',
  EXCHANGE_FUND: 'Fundo cambial',
  FI_INFRA: 'FI-Infra',
  FI_AGRO: 'FI-Agro',
  RETIREMENT: 'Previdência',
  STOCK: 'Ação',
  ETF: 'ETF',
  REAL_ESTATE_FUND: 'FII',
  BDR: 'BDR',
  DERIVATIVES: 'Derivativo',
  OPTION: 'Opção',
  STRUCTURED_NOTE: 'COE',
  OTHER: 'Investimento',
};

const TYPE_LABEL: Record<string, string> = {
  FIXED_INCOME: 'Renda fixa',
  MUTUAL_FUND: 'Fundo',
  EQUITY: 'Renda variável',
  SECURITY: 'Previdência',
  COE: 'COE',
  ETF: 'ETF',
  OTHER: 'Investimento',
};

/** Rótulo do produto (subtype manda; type é o reserva). */
export function investmentProductLabel(p: Pick<InvestmentPosition, 'type' | 'subtype'>): string {
  return (
    (p.subtype && SUBTYPE_LABEL[p.subtype]) || TYPE_LABEL[p.type] || 'Investimento'
  );
}

/**
 * Emissor resumido: tira sufixo jurídico ("S.A.", "LTDA", "S/A") e
 * normaliza caixa alta gritada ("BANCO EXEMPLO" → "Banco Exemplo"),
 * preservando siglas curtas conhecidas (BTG, XP, BMG...).
 */
export function shortIssuerName(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  s = s.replace(/[\s,.-]+(s\.?\s?a\.?|ltda\.?|eireli|me|epp)$/i, '').trim();
  s = s.replace(/[\s,.-]+(institui[çc][ãa]o de pagamento|banco m[úu]ltiplo)$/i, '').trim();
  if (!s) return '';
  const isShouting = s === s.toUpperCase() && /[A-ZÀ-Ú]/.test(s);
  if (!isShouting) return s;
  const keepUpper = new Set(['BTG', 'XP', 'BMG', 'C6', 'SICOOB', 'SICREDI', 'BRB', 'ABC']);
  return s
    .split(' ')
    .map((w) => {
      if (keepUpper.has(w)) return w;
      if (w.length <= 2) return w.toLowerCase();
      return w.charAt(0) + w.slice(1).toLowerCase();
    })
    .join(' ')
    .replace(/^./, (c) => c.toUpperCase());
}

/**
 * Nome curto da posição: "CDB · Banco Exemplo". O emissor vem de
 * `issuer`; sem ele, tenta o trecho depois do hífen do nome cru
 * ("CDB - <emissor>"); sem nenhum dos dois, só o produto — nunca o
 * nome cru gigante, nunca emissor inventado.
 */
export function shortInvestmentName(
  p: Pick<InvestmentPosition, 'name' | 'type' | 'subtype' | 'issuer'>,
): string {
  const product = investmentProductLabel(p);
  let issuer = p.issuer ? shortIssuerName(p.issuer) : '';
  if (!issuer && p.name) {
    const dash = p.name.split(/\s[-–—]\s/);
    if (dash.length > 1) issuer = shortIssuerName(dash.slice(1).join(' - '));
  }
  // Emissor igual ao produto (ex.: name "CDB", issuer "CDB") não repete.
  if (!issuer || issuer.toLowerCase() === product.toLowerCase()) return product;
  return `${product} · ${issuer}`;
}

// ── Rendimento, impostos, líquido ───────────────────────────────────────

/**
 * Rendimento bruto exibível, ou null quando não dá para derivar sem
 * inventar. Derivado (amount − amountOriginal) manda; amountProfit do
 * banco é o reserva quando falta um dos dois.
 */
export function positionProfit(p: InvestmentPosition): number | null {
  if (p.amount !== undefined && p.amountOriginal !== undefined) {
    return round2(p.amount - p.amountOriginal);
  }
  if (p.amountProfit !== undefined && Number.isFinite(p.amountProfit)) {
    return round2(p.amountProfit);
  }
  return null;
}

/** Impostos totais informados (taxes + taxes2), ou null se nenhum veio. */
export function positionTaxes(p: InvestmentPosition): number | null {
  if (p.taxes === undefined && p.taxes2 === undefined) return null;
  return round2((p.taxes ?? 0) + (p.taxes2 ?? 0));
}

// ── Taxa legível ────────────────────────────────────────────────────────

/** Número pt-BR sem zeros à toa: 120 → "120", 6.5 → "6,5", 13.75 → "13,75". */
export function formatRateNumber(n: number): string {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

const INDEX_LABEL: Record<string, string> = {
  CDI: 'CDI',
  SELIC: 'Selic',
  IPCA: 'IPCA',
  IGPM: 'IGP-M',
  EURO: 'euro',
  DOLAR: 'dólar',
};

/**
 * Taxa como se lê no extrato, ou null quando o banco não informou:
 * - CDI/Selic com percentual do índice: "120% do CDI", "100% da Selic";
 * - IPCA/IGP-M: o spread é o fixedAnnualRate (ou rate pequeno, quando
 *   é assim que veio): "IPCA + 6,5% a.a."; sem spread, só "IPCA";
 * - prefixado (fixedAnnualRate sem índice): "13,5% a.a. prefixado";
 * - rate solto com periodicidade anual/diária: "12% a.a." / "0,04% ao dia".
 * ratePeriodicity DAILY num CDB de CDI é o normal (rendimento diário)
 * e não polui o rótulo.
 */
export function investmentRateLabel(p: InvestmentPosition): string | null {
  const index = p.rateType ? INDEX_LABEL[p.rateType.toUpperCase()] : undefined;
  const rate = p.rate !== undefined && Number.isFinite(p.rate) && p.rate > 0 ? p.rate : undefined;
  const fixed =
    p.fixedAnnualRate !== undefined && Number.isFinite(p.fixedAnnualRate) && p.fixedAnnualRate > 0
      ? p.fixedAnnualRate
      : undefined;

  if (index === 'CDI' || index === 'Selic') {
    if (rate !== undefined) return `${formatRateNumber(rate)}% ${index === 'CDI' ? 'do' : 'da'} ${index}`;
    return index;
  }
  if (index === 'IPCA' || index === 'IGP-M') {
    const spread = fixed ?? (rate !== undefined && rate < 50 ? rate : undefined);
    return spread !== undefined ? `${index} + ${formatRateNumber(spread)}% a.a.` : index;
  }
  if (index) {
    return rate !== undefined ? `${formatRateNumber(rate)}% do ${index}` : index;
  }
  if (fixed !== undefined) return `${formatRateNumber(fixed)}% a.a. prefixado`;
  if (rate !== undefined) {
    const periodicity = (p.ratePeriodicity ?? '').toUpperCase();
    if (periodicity === 'YEARLY' || periodicity === 'ANUAL') return `${formatRateNumber(rate)}% a.a.`;
    if (periodicity === 'DAILY' || periodicity === 'DIARIO' || periodicity === 'DIÁRIO') {
      return `${formatRateNumber(rate)}% ao dia`;
    }
    if (periodicity === 'MONTHLY' || periodicity === 'MENSAL') return `${formatRateNumber(rate)}% ao mês`;
    return `${formatRateNumber(rate)}%`;
  }
  return null;
}

// ── Vencimento ──────────────────────────────────────────────────────────

/** 'YYYY-MM-DD' → 'DD/MM/AAAA'; inválido/ausente → null (omite, não inventa). */
export function formatDueDate(iso: string | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-');
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(m) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return `${d}/${m}/${y}`;
}
