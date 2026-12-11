/**
 * Categorias canônicas + sugestão inteligente (rodada 3, entrega 2 —
 * tarefa 10). Funções puras, sem rede: a sugestão e o autocomplete usam
 * só o payload limitado do bootstrap (descriptionHints, teto 50) e os
 * lançamentos do mês já em memória — nenhum request por tecla.
 *
 * Lista canônica: as 6 fixas históricas da v2 (Moradia, Mercado,
 * Transporte, Assinaturas, Saúde, Lazer) + Alimentação (já existe nos
 * dados/categorias do motor) + Educação, Compras, Viagem, Outros e
 * Receita. Categorias reais do usuário fora da lista (ex.: texto livre
 * da Pluggy) entram na lista do seletor como estão — nunca somem nem
 * são renomeadas.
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

/**
 * Lista do seletor: canônicas + categorias reais presentes nos dados
 * (hints/lançamentos) que não estejam na lista, na ordem em que
 * aparecem. Comparação sem acento/caixa para não duplicar "saúde".
 */
export function categoryOptions(extra: Iterable<string>): string[] {
  const seen = new Set(CANONICAL_CATEGORIES.map(normalizeText));
  const list: string[] = [...CANONICAL_CATEGORIES];
  for (const name of extra) {
    const clean = name?.trim();
    if (!clean) continue;
    const key = normalizeText(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
  }
  return list;
}

/** Filtra categorias pela busca (sem acento/caixa). */
export function filterCategories(options: string[], query: string): string[] {
  const q = normalizeText(query);
  if (!q) return options;
  return options.filter((c) => normalizeText(c).includes(q));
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
    if (normalizeText(h.description) === desc && h.category?.trim()) {
      return { category: h.category.trim(), source: 'aprendido' };
    }
  }
  // Aprendido: a descrição digitada é o começo de uma conhecida (ou o
  // contrário) — ex.: "pao de acucar" × "Pão de açúcar - Supermercado".
  for (const h of hints) {
    const known = normalizeText(h.description);
    if (!h.category?.trim() || known.length < 3) continue;
    if (known.startsWith(desc) || desc.startsWith(known)) {
      return { category: h.category.trim(), source: 'aprendido' };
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
