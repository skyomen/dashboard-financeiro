/**
 * Mensagens de erro amigáveis (item 14 da finalização, 2026-12-10).
 *
 * Regra do usuário: nenhuma mensagem técnica chega à tela. O servidor
 * devolve só mensagens amigáveis em pt-BR; o detalhe técnico vai só para
 * o log do servidor (`console.error`).
 *
 * Como funciona: o provedor (banco/mock) lança erros de validação já
 * amigáveis ("Dê um nome para a conta.", "O valor precisa ser maior que
 * zero.", "Cartão não encontrado." etc.) — esses passam como estão. Todo
 * o resto (Prisma, rede, Pluggy, infra) é trocado pela mensagem genérica
 * amigável de cada rota. O casamento é por padrão conhecido, nunca por
 * substring curta: "data" casaria com "database".
 *
 * Usado dos dois lados: as rotas de API (`src/app/api/`) e o cliente
 * (`src/lib/v2/api.ts` + telas), como segunda barreira — mesmo que uma
 * rota antiga devolva texto cru, a tela nunca o exibe.
 */

/** Padrões de mensagens que já são amigáveis e podem ir para a tela. */
const FRIENDLY_PATTERNS: RegExp[] = [
  // Validação do provedor (src/lib/data/db.ts e mock.ts).
  /^Dê /,
  /^Informe /,
  /^A (descrição|data|categoria|origem|foto|meta) /,
  /^O (valor|dia|limite|tipo|nome) /,
  /^Os últimos 4 dígitos/,
  /^Forma de pagamento inválida\./,
  /^Cor do cartão inválida\./,
  /não encontrad[oa]\./,
  /muito longo/,
  // Genéricas amigáveis que as próprias rotas devolvem.
  /^Erro ao /,
  /^Falha (ao|na|em) /,
  /^Não foi possível/,
  /^Não consegui/,
  /^Nada para (alterar|atualizar)\./,
  /^Mês inválido\./,
  /^Conexão não identificada\./,
  /^(Meta|Bem|Movimentação|Sugestão) não identificad[oa]\./,
  // Login (src/app/api/auth/login/route.ts).
  /^Senha incorreta\./,
  /^Muitas tentativas\./,
  /^Login indisponível/,
];

/** true quando a mensagem já é amigável e pode ser exibida ao usuário. */
export function isFriendlyErrorMessage(message: string): boolean {
  const m = message.trim();
  if (!m) return false;
  return FRIENDLY_PATTERNS.some((re) => re.test(m));
}

/**
 * Devolve a mensagem do erro quando ela já é amigável; senão, a mensagem
 * genérica amigável (`fallback`). O erro cru nunca vaza para a tela.
 */
export function friendlyErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : '';
  return isFriendlyErrorMessage(raw) ? raw.trim() : fallback;
}

/** Registra o detalhe técnico no log do servidor (nunca na tela). */
export function logApiError(tag: string, err: unknown): void {
  console.error(tag, err);
}
