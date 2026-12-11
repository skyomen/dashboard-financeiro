/**
 * Categorias canônicas + sugestão inteligente (rodada 3, entrega 2 —
 * tarefa 10). Funções puras, sem rede: a sugestão e o autocomplete usam
 * só o payload limitado do bootstrap (descriptionHints, teto 50) e os
 * lançamentos do mês já em memória — nenhum request por tecla.
 *
 * Lista canônica: as 6 fixas históricas da v2 (Moradia, Mercado,
 * Transporte, Assinaturas, Saúde, Lazer) + Alimentação + Educação,
 * Compras, Viagem, Outros e Receita.
 *
 * TAREFA 7 (2026-12-11) — NADA ALEATÓRIO: só estas categorias existem
 * no app. A categoria que vem da conexão com o banco ou (a) casa com
 * uma canônica, (b) mapeia por correspondência CLARA no dicionário
 * abaixo, ou (c) o lançamento entra na fila de categorização
 * ("A categorizar", um ESTADO — nunca uma categoria selecionável).
 * Nenhuma categoria nova nasce de texto livre da conexão, e o seletor
 * só oferece as canônicas.
 */
import type { DescriptionHint } from './types';

export const CANONICAL_CATEGORIES = [
  'Moradia',
  'Mercado',
  'Alimentação',
  'Transporte',
  'Assinaturas',
  'Saúde',
  'Lazer',
  'Educação',
  'Compras',
  'Viagem',
  'Outros',
  'Receita',
] as const;

/** Minúsculas, sem acento, espaços colapsados — base de toda comparação. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Rótulo do ESTADO pendente (fila de categorização). Não é categoria:
 * nunca aparece no seletor nem pode ser escolhida/gravada como escolha
 * do usuário — só agrupa honestamente nos totais até ele classificar. */
export const PENDING_CATEGORY = 'A categorizar';

/** Grafia canônica de um nome (sem acento/caixa), ou null se não é padrão. */
export function canonicalCategory(name: string | null | undefined): string | null {
  if (!name || typeof name !== 'string') return null;
  const key = normalizeText(name);
  if (!key) return null;
  return CANONICAL_CATEGORIES.find((c) => normalizeText(c) === key) ?? null;
}

export function isCanonicalCategory(name: string | null | undefined): boolean {
  return canonicalCategory(name) !== null;
}

/**
 * Lista do seletor: SOMENTE as canônicas (tarefa 7). O parâmetro
 * `extra` (categorias presentes nos dados) é aceito por compatibilidade
 * com os chamadores, mas NADA fora da lista padrão entra — categoria
 * aleatória vinda da conexão vai para a fila, não para o seletor.
 */
export function categoryOptions(_extra?: Iterable<string>): string[] {
  return [...CANONICAL_CATEGORIES];
}

/**
 * Dicionário de mapeamento conexão → categoria padrão. SÓ
 * correspondência clara (nome equivalente em português/inglês, como os
 * bancos/Open Finance costumam rotular). Chaves normalizadas (sem
 * acento/caixa). De fora, de propósito — vão para a fila porque são
 * ambíguos ou significam "não sei": "outros/other/uncategorized",
 * "transferencia/transfer/pix/ted", "pagamento de fatura",
 * "investimento/investment", "taxas/fees/juros", "servicos/services"
 * (genérico demais), "compras" de cartão genérico NÃO — "shopping/
 * compras" é claro e mapeia. Receita só quando o rótulo diz receita/
 * salário/renda — crédito genérico não vira Receita sozinho.
 */
const BANK_CATEGORY_MAP: Record<string, string> = {
  // Moradia
  moradia: 'Moradia', housing: 'Moradia', home: 'Moradia', casa: 'Moradia',
  rent: 'Moradia', aluguel: 'Moradia', utilities: 'Moradia',
  'contas da casa': 'Moradia', 'household utilities': 'Moradia',
  // Mercado (supermercado)
  mercado: 'Mercado', supermercado: 'Mercado', groceries: 'Mercado',
  grocery: 'Mercado', supermarket: 'Mercado', 'food and groceries': 'Mercado',
  // Alimentação
  alimentacao: 'Alimentação', 'food and drink': 'Alimentação',
  'food & drink': 'Alimentação', restaurants: 'Alimentação',
  restaurante: 'Alimentação', restaurantes: 'Alimentação', dining: 'Alimentação',
  'eating out': 'Alimentação', delivery: 'Alimentação',
  // Transporte
  transporte: 'Transporte', transportation: 'Transporte', transport: 'Transporte',
  mobility: 'Transporte', mobilidade: 'Transporte', fuel: 'Transporte',
  combustivel: 'Transporte', automotive: 'Transporte',
  // Assinaturas
  assinaturas: 'Assinaturas', subscriptions: 'Assinaturas',
  subscription: 'Assinaturas', streaming: 'Assinaturas',
  // Saúde
  saude: 'Saúde', health: 'Saúde', healthcare: 'Saúde', pharmacy: 'Saúde',
  farmacia: 'Saúde', medical: 'Saúde', 'health and fitness': 'Saúde',
  fitness: 'Saúde', academia: 'Saúde',
  // Lazer
  lazer: 'Lazer', entertainment: 'Lazer', leisure: 'Lazer',
  entretenimento: 'Lazer', hobbies: 'Lazer',
  // Educação
  educacao: 'Educação', education: 'Educação', ensino: 'Educação',
  // Compras
  compras: 'Compras', shopping: 'Compras', retail: 'Compras',
  vestuario: 'Compras', clothing: 'Compras',
  // Viagem
  viagem: 'Viagem', viagens: 'Viagem', travel: 'Viagem', trips: 'Viagem',
  hospedagem: 'Viagem', lodging: 'Viagem',
  // Receita (só rótulo explícito)
  receita: 'Receita', income: 'Receita', salario: 'Receita', salary: 'Receita',
  renda: 'Receita', earnings: 'Receita',
};

/**
 * Mapeia a categoria crua da conexão para uma padrão, ou null quando
 * não há correspondência clara (→ fila). Aceita hierarquia com
 * ">" ou "/" tentando o todo e cada segmento (ex.:
 * "Food and Drink > Restaurants"). Nunca inventa: sem casamento exato
 * no dicionário (ou canônica), null.
 */
export function mapBankCategory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const direct = canonicalCategory(raw);
  if (direct) {
    // "Outros" vindo do banco significa "não classificado", não uma
    // escolha: vai para a fila em vez de disfarçar de categorizado.
    return direct === 'Outros' ? null : direct;
  }
  const whole = BANK_CATEGORY_MAP[normalizeText(raw)];
  if (whole) return whole;
  for (const segment of raw.split(/[>/|]/)) {
    const seg = segment.trim();
    if (!seg) continue;
    const canon = canonicalCategory(seg);
    if (canon && canon !== 'Outros') return canon;
    const mapped = BANK_CATEGORY_MAP[normalizeText(seg)];
    if (mapped) return mapped;
  }
  return null;
}

export interface ResolvedCategory {
  /** Categoria exibida/agrupada: canônica ou PENDING_CATEGORY. */
  category: string;
  pending: boolean;
  /** Como chegou aqui: escolha dele, regra aprendida, banco mapeado, fila. */
  source: 'manual' | 'learned' | 'bank' | 'pending';
}

/**
 * Resolve a categoria de um lançamento (precedência da tarefa 7):
 * 1) escolha manual dele (override) — vence tudo, se for canônica;
 * 2) regra aprendida descrição→categoria (canônica);
 * 3) categoria da conexão com correspondência clara (canônica/mapeada);
 * 4) fila: PENDING_CATEGORY. O dado cru nunca vira categoria nova.
 */
export function resolveCategory(input: {
  manualCategory?: string | null;
  learnedCategory?: string | null;
  bankCategory?: string | null;
}): ResolvedCategory {
  const manual = canonicalCategory(input.manualCategory);
  if (manual) return { category: manual, pending: false, source: 'manual' };
  const learned = canonicalCategory(input.learnedCategory);
  if (learned) return { category: learned, pending: false, source: 'learned' };
  const bank = mapBankCategory(input.bankCategory);
  if (bank) return { category: bank, pending: false, source: 'bank' };
  return { category: PENDING_CATEGORY, pending: true, source: 'pending' };
}

/**
 * Descrições genéricas demais para virar regra aprendida: categorizar
 * um "Pix" não pode classificar todos os Pix futuros. Critério
 * (documentado): chave normalizada (sem números/pontuação, ver
 * normalizeDescription) com pelo menos 3 caracteres, contendo letra, e
 * fora desta lista de termos genéricos de movimentação bancária.
 * "Uber", "TIM", "Netflix" aprendem; "Pix", "Pagamento", "Compra",
 * "Transferência", "Boleto", "Tarifa" não — nesses, só o lançamento
 * escolhido sai da fila.
 */
const GENERIC_DESCRIPTIONS = new Set([
  'pix', 'pagamento', 'pagamentos', 'compra', 'compras', 'debito', 'credito',
  'transferencia', 'transferencias', 'saque', 'deposito', 'tarifa', 'tarifas',
  'juros', 'fatura', 'boleto', 'ted', 'doc', 'estorno', 'rendimento',
  'aplicacao', 'resgate', 'cobranca', 'lancamento', 'movimentacao',
  'pagamento de fatura', 'compra no debito', 'compra no credito',
  'transferencia pix', 'pix enviado', 'pix recebido', 'outros', 'outro',
]);

export function isLearnableDescriptionKey(key: string): boolean {
  const k = normalizeText(key);
  if (k.length < 3) return false;
  if (!/[a-z]/.test(k)) return false;
  if (GENERIC_DESCRIPTIONS.has(k)) return false;
  return true;
}

/** Filtra categorias pela busca (sem acento/caixa). */
export function filterCategories(options: string[], query: string): string[] {
  const q = normalizeText(query);
  if (!q) return options;
  return options.filter((c) => normalizeText(c).includes(q));
}

/**
 * Pagamento de fatura de cartão lançado como débito na conta (§8.9,
 * risco nº 1 da auditoria de ciclo): quando a fatura vence, o banco
 * debita a conta ("Pagamento de fatura") e credita o cartão. A fatura
 * já conta como despesa pelo ciclo do cartão — somar esse débito de
 * novo dobraria o valor em total, categorias e vencimentos.
 *
 * Critério SEGURO (só reconhece o que é inequivocamente pagamento de
 * fatura de cartão; na dúvida, NÃO reconhece e o lançamento conta
 * normalmente — nunca apaga despesa legítima parecida):
 * - só débito SEM cartão (o crédito espelho no cartão já não soma);
 * - lançamento manual nunca é reconhecido (ele lançou de propósito);
 * - categoria crua do banco exatamente "pagamento de fatura" /
 *   "credit card payment" (e variantes com "cartão"), OU descrição
 *   que começa com o padrão fechado abaixo. O sufixo livre só é
 *   aceito quando NÃO começa com de/do/da/dos/das: "Pagamento de
 *   fatura Nubank" reconhece; "Pagamento de fatura de energia",
 *   "fatura do celular" e "pagamento de boleto" NÃO reconhecem.
 *   Exceção (§8.10): sufixo de/do/da + nome de banco conhecido ou de
 *   cartão do app ("Pagamento de fatura do Nubank") reconhece.
 * Quem chama ainda exige existir cartão no app (sem cartão, a fatura
 * não está contada em outro lugar e o débito é despesa de verdade).
 * O lançamento continua visível em Movimentações — só sai dos totais.
 */
const INVOICE_PAYMENT_BANK_CATEGORIES = new Set([
  'pagamento de fatura',
  'pagamento fatura',
  'pagamento de cartao',
  'pagamento de cartao de credito',
  'credit card payment',
  'card payment',
]);

const INVOICE_PAYMENT_DESCRIPTION =
  /^(?:pagamento|pagto\.?|debito automatico|deb\.? automatico|debito em conta)(?: de| do| da)? (?:fatura(?: (?:do|da|de) cartao(?: de credito)?| cartao(?: de credito)?)?|cartao(?: de credito)?)(?:\s+(?!de\b|do\b|da\b|dos\b|das\b).*)?$/;

/**
 * §8.10 — "Pagamento de fatura do Nubank" (sufixo de/do/da + nome do
 * banco) NÃO casava no padrão fechado acima e o pagamento da fatura
 * vencida dobrava dentro do Total despesas do mês do pagamento. O
 * sufixo com preposição só é aceito quando o que segue é nome de
 * banco conhecido ou nome de um cartão do app (cardNames) — "fatura
 * de energia", "fatura do celular" continuam fora.
 */
const INVOICE_PAYMENT_BANK_TOKENS = new Set([
  'nubank', 'nu', 'itau', 'bradesco', 'santander', 'inter', 'btg',
  'xp', 'c6', 'picpay', 'caixa', 'banco do brasil', 'bb', 'sicoob',
  'sicredi', 'will', 'neon', 'original', 'safra', 'pan', 'bmg',
  'mercado pago', 'pagbank', 'stone', 'rico', 'modal', 'sofisa',
]);

const INVOICE_PAYMENT_BANK_SUFFIX =
  /^(?:pagamento|pagto\.?|debito automatico|deb\.? automatico|debito em conta)(?: de| do| da)? fatura (?:do|da|de) (.+)$/;

export function isInvoicePaymentDebit(
  tx: {
    type: string;
    cardId?: string;
    description: string;
    category?: string;
    bankCategory?: string;
    manual?: boolean;
  },
  cardNames: string[] = [],
): boolean {
  if (tx.type !== 'DEBIT' || tx.cardId || tx.manual) return false;
  const bank = tx.bankCategory ? normalizeText(tx.bankCategory) : '';
  if (bank && INVOICE_PAYMENT_BANK_CATEGORIES.has(bank)) return true;
  // Ele categorizou o lançamento numa categoria padrão: a escolha dele
  // vence o reconhecimento por descrição (conta como ele classificou).
  if (canonicalCategory(tx.category)) return false;
  const desc = normalizeText(tx.description);
  if (INVOICE_PAYMENT_DESCRIPTION.test(desc)) return true;
  const suffix = INVOICE_PAYMENT_BANK_SUFFIX.exec(desc)?.[1]?.trim();
  if (!suffix) return false;
  if (INVOICE_PAYMENT_BANK_TOKENS.has(suffix)) return true;
  // Nome de cartão do app ("nubank ultravioleta"): casa se o sufixo é
  // uma palavra distintiva do nome ou o nome inteiro.
  return cardNames.some((name) => {
    const normalized = normalizeText(name);
    if (normalized === suffix) return true;
    return normalized
      .split(' ')
      .some((word) => word.length >= 3 && word === suffix && !['cartao', 'credito'].includes(word));
  });
}

/**
 * Crédito no cartão que é o PAGAMENTO da fatura anterior ("Pagamento
 * recebido"): não abate a fatura do ciclo em que caiu — ele quita o
 * ciclo anterior, já contado como despesa do mês dele. Qualquer outro
 * crédito no cartão (estorno, reembolso, cashback) abate a fatura do
 * ciclo, como no banco (§8.10).
 */
const CARD_PAYMENT_CREDIT_DESCRIPTION =
  /^(?:pagamento recebido|pagamento de fatura|pagamento fatura|pagamento efetuado|pagamento realizado|payment received|credito de pagamento|pagto recebido)\b/;

export function isCardPaymentCredit(tx: {
  type: string;
  cardId?: string;
  description: string;
  bankCategory?: string;
}): boolean {
  if (tx.type !== 'CREDIT' || !tx.cardId) return false;
  const bank = tx.bankCategory ? normalizeText(tx.bankCategory) : '';
  if (bank && INVOICE_PAYMENT_BANK_CATEGORIES.has(bank)) return true;
  return CARD_PAYMENT_CREDIT_DESCRIPTION.test(normalizeText(tx.description));
}

/**
 * Não-despesas de conta (§8.14): dinheiro que só mudou de lugar —
 * transferência para ele mesmo, aplicação em investimento,
 * transferência interna — não é despesa do mês; e o espelho em
 * crédito (resgate, transferência recebida dele mesmo) não é receita.
 * Somar isso inflava o Total despesas (dados reais dez/2026:
 * R$ 3.062,02 de "Same person transfer" + R$ 1.400,00 de "Aplicação
 * RDB" dentro dos "oito mil e pouco"). O lançamento continua VISÍVEL
 * em Movimentações, marcado "não soma" (mesmo padrão do pagamento de
 * fatura) — só sai de total/categorias/timeline/receita.
 *
 * Critério CONSERVADOR (na dúvida, NÃO reconhece e conta normalmente
 * — nunca esconde despesa legítima parecida):
 * - só lançamento SEM cartão e NÃO manual (manual ele lançou de
 *   propósito; idem pagamento de fatura);
 * - a escolha dele vence: se o lançamento está numa categoria padrão
 *   (ele categorizou, ou regra aprendida da escolha dele), conta como
 *   ele classificou — o reconhecimento só age sobre lançamento ainda
 *   pendente de categorização. Para voltar a contar uma não-despesa,
 *   basta categorizá-la; para tirar uma despesa, não há atalho além
 *   do critério abaixo (nada de categoria nova inventada);
 * - transferência para si mesmo / interna: SÓ pelo rótulo cru do
 *   banco exato ("Same person transfer", "Internal transfer" e
 *   equivalentes) ou descrição explícita de mesma titularidade.
 *   "Transferência enviada pelo Pix" sozinha NÃO reconhece — Pix para
 *   terceiro (Daniel, Caixa, Portoseg, estacionamento) continua
 *   despesa;
 * - aplicação (débito): rótulo do banco exato de investimento
 *   ("Investments" etc.) ou descrição fechada "Aplicação RDB/CDB/…";
 * - resgate (crédito): SÓ descrição fechada de resgate — crédito com
 *   rótulo de investimento pode ser rendimento (receita de verdade)
 *   e continua contando.
 */
export type NonExpenseKind = 'same-person' | 'internal-transfer' | 'investment' | 'redemption';

const SAME_PERSON_BANK_CATEGORIES = new Set([
  'same person transfer',
  'transferencia mesma pessoa',
  'transferencia entre contas proprias',
  'transferencia mesma titularidade',
]);

const INTERNAL_TRANSFER_BANK_CATEGORIES = new Set([
  'internal transfer',
  'transferencia interna',
  'transfer between accounts',
  'transferencia entre contas',
]);

const INVESTMENT_BANK_CATEGORIES = new Set([
  'investments',
  'investment',
  'investimento',
  'investimentos',
]);

const SAME_PERSON_DESCRIPTION =
  /^(?:transferencia|pix|ted)(?: enviada| enviado| recebida| recebido)? (?:entre contas proprias|para (?:mim|a mesma titularidade)|mesma titularidade)\b/;
const INTERNAL_TRANSFER_DESCRIPTION = /^transferencia interna\b/;
const INVESTMENT_DEBIT_DESCRIPTION =
  /^(?:aplicacao|aporte)(?: em| no| na| de)? (?:rdb|cdb|lci|lca|tesouro|fundo|poupanca|caixinha|cofrinho|investimento)\b|^(?:compra|aquisicao) de (?:cdb|lci|lca|tesouro)\b/;
const REDEMPTION_CREDIT_DESCRIPTION =
  /^(?:resgate|credito de resgate|retirada)(?: de| do| da| em)? (?:rdb|cdb|lci|lca|tesouro|fundo|poupanca|caixinha|cofrinho|investimento|aplicacao)\b/;

export interface NonExpenseTxLike {
  type: string;
  cardId?: string;
  description: string;
  category?: string;
  bankCategory?: string;
  categoryPending?: boolean;
  manual?: boolean;
}

/** Tipo de não-despesa/não-receita de conta, ou null se conta normal. */
export function nonExpenseAccountKind(tx: NonExpenseTxLike): NonExpenseKind | null {
  if (tx.cardId || tx.manual) return null;
  if (tx.type !== 'DEBIT' && tx.type !== 'CREDIT') return null;
  // Escolha dele (categoria padrão, sem pendência) vence o critério.
  if (!tx.categoryPending && canonicalCategory(tx.category)) return null;
  const bank = normalizeText(tx.bankCategory ?? tx.category ?? '');
  const desc = normalizeText(tx.description);
  if (SAME_PERSON_BANK_CATEGORIES.has(bank) || SAME_PERSON_DESCRIPTION.test(desc)) {
    return 'same-person';
  }
  if (INTERNAL_TRANSFER_BANK_CATEGORIES.has(bank) || INTERNAL_TRANSFER_DESCRIPTION.test(desc)) {
    return 'internal-transfer';
  }
  if (tx.type === 'DEBIT') {
    if (INVESTMENT_BANK_CATEGORIES.has(bank) || INVESTMENT_DEBIT_DESCRIPTION.test(desc)) {
      return 'investment';
    }
    return null;
  }
  // Crédito: só resgate explícito sai da receita (rendimento conta).
  if (REDEMPTION_CREDIT_DESCRIPTION.test(desc)) return 'redemption';
  return null;
}

/** Débito de conta que NÃO é despesa (transferência p/ si, aplicação…). */
export function isNonExpenseAccountDebit(tx: NonExpenseTxLike): boolean {
  return tx.type === 'DEBIT' && nonExpenseAccountKind(tx) !== null;
}

/** Crédito de conta que NÃO é receita (resgate, transferência dele…). */
export function isNonRevenueAccountCredit(tx: NonExpenseTxLike): boolean {
  return tx.type === 'CREDIT' && nonExpenseAccountKind(tx) !== null;
}

/** Rótulo curto "… · não soma" para a lista, ou null se soma normal. */
export function nonExpenseLabel(tx: NonExpenseTxLike): string | null {
  switch (nonExpenseAccountKind(tx)) {
    case 'same-person':
      return 'transferência para você · não soma';
    case 'internal-transfer':
      return 'transferência interna · não soma';
    case 'investment':
      return 'aplicação · não soma';
    case 'redemption':
      return 'resgate · não soma';
    default:
      return null;
  }
}

/**
 * Regras transparentes por palavra-chave (segunda camada da sugestão,
 * depois do aprendido). Ordem importa: a primeira que casa vence.
 * Palavras comparadas sem acento/caixa, como substring da descrição.
 */
const KEYWORD_RULES: { category: string; words: string[] }[] = [
  // Antes de Mercado: "Mercado Livre" é compra, não supermercado.
  { category: 'Compras', words: ['mercado livre'] },
  {
    category: 'Mercado',
    words: ['mercado', 'supermercado', 'hipermercado', 'atacadao', 'assai', 'carrefour', 'pao de acucar', 'extra ', 'feira', 'hortifruti', 'sacolao'],
  },
  {
    category: 'Alimentação',
    words: ['restaurante', 'padaria', 'lanchonete', 'ifood', 'rappi', 'pizza', 'hamburguer', 'almoco', 'jantar', 'cafe', 'acai', 'sorvete', 'delivery'],
  },
  {
    category: 'Transporte',
    words: ['uber', '99app', '99 ', 'taxi', 'combustivel', 'gasolina', 'etanol', 'posto', 'estacionamento', 'pedagio', 'onibus', 'metro', 'passagem', 'bilhete unico'],
  },
  {
    category: 'Moradia',
    words: ['aluguel', 'condominio', 'iptu', 'energia', 'luz ', 'agua', 'gas ', 'internet', 'fibra', 'reforma', 'moveis'],
  },
  {
    category: 'Saúde',
    words: ['farmacia', 'drogaria', 'medico', 'dentista', 'plano de saude', 'academia', 'exame', 'hospital', 'clinica', 'terapia'],
  },
  {
    category: 'Assinaturas',
    words: ['netflix', 'spotify', 'youtube', 'amazon prime', 'disney', 'hbo', 'max ', 'apple.com', 'google', 'microsoft', 'assinatura', 'streaming', 'icloud'],
  },
  {
    category: 'Educação',
    words: ['escola', 'faculdade', 'curso', 'livro', 'udemy', 'alura', 'mensalidade escolar', 'ingles'],
  },
  {
    category: 'Lazer',
    words: ['cinema', 'show', 'teatro', 'ingresso', 'jogo', 'game', 'steam', 'playstation', 'xbox', 'bar ', 'festa'],
  },
  {
    category: 'Viagem',
    words: ['hotel', 'hospedagem', 'airbnb', 'voo', 'aereo', 'latam', 'gol ', 'azul', 'booking'],
  },
  {
    category: 'Compras',
    words: ['amazon', 'mercado livre', 'shopee', 'shein', 'roupa', 'calcado', 'tenis', 'shopping', 'loja'],
  },
];

export interface CategorySuggestion {
  category: string;
  /** 'aprendido' = veio de lançamento real dele; 'regra' = palavra-chave. */
  source: 'aprendido' | 'regra';
}

/**
 * Sugere a categoria a partir da descrição:
 * 1) aprendido — descrição conhecida nos hints (igual ou prefixo forte)
 *    devolve a categoria que ele já usou;
 * 2) regra por palavra-chave transparente.
 * Sem casamento, null (nenhuma sugestão inventada).
 */
export function suggestCategory(
  description: string,
  hints: DescriptionHint[],
): CategorySuggestion | null {
  const desc = normalizeText(description);
  if (desc.length < 3) return null;

  // 1) Aprendido: igualdade exata primeiro.
  for (const h of hints) {
    const canon = canonicalCategory(h.category);
    if (normalizeText(h.description) === desc && canon) {
      return { category: canon, source: 'aprendido' };
    }
  }
  // Aprendido: a descrição digitada é o começo de uma conhecida (ou o
  // contrário) — ex.: "pao de acucar" × "Pão de açúcar - Supermercado".
  for (const h of hints) {
    const known = normalizeText(h.description);
    const canon = canonicalCategory(h.category);
    if (!canon || known.length < 3) continue;
    if (known.startsWith(desc) || desc.startsWith(known)) {
      return { category: canon, source: 'aprendido' };
    }
  }

  // 2) Palavra-chave.
  for (const rule of KEYWORD_RULES) {
    if (rule.words.some((w) => desc.includes(normalizeText(w)))) {
      return { category: rule.category, source: 'regra' };
    }
  }
  return null;
}

/**
 * Autocomplete de descrição a partir dos hints reais (bootstrap, teto
 * 50): casa sem acento/caixa, prefixo primeiro, depois substring.
 * Sem histórico ou sem casamento → lista vazia (estado honesto).
 */
export function descriptionSuggestions(
  query: string,
  hints: DescriptionHint[],
  limit = 5,
): DescriptionHint[] {
  const q = normalizeText(query);
  if (q.length < 2) return [];
  const prefix: DescriptionHint[] = [];
  const substring: DescriptionHint[] = [];
  const seen = new Set<string>();
  for (const h of hints) {
    const key = normalizeText(h.description);
    if (!key || seen.has(key) || key === q) continue;
    if (key.startsWith(q)) {
      seen.add(key);
      prefix.push(h);
    } else if (key.includes(q)) {
      seen.add(key);
      substring.push(h);
    }
  }
  return [...prefix, ...substring].slice(0, limit);
}
