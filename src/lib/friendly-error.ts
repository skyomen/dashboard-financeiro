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
  // Login (src/app/api/auth/login/route.ts + setup/set-password).
  /^Senha incorreta\./,
  /^Nome, e-mail ou senha incorretos\./,
  /^Muitas tentativas\./,
  /^Login indisponível/,
  /^A senha precisa ter:/,
  /^As senhas não coincidem\./,
  /^A conta já tem uma senha/,
  /^Informe seu (nome|sobrenome|e-mail)/,
  /^Informe um e-mail válido\./,
  /^Não foi possível concluir a configuração/,
  /^Você já tem uma senha definida\./,
  /^Defina uma senha primeiro/,
  // Rodada 3: instrumento/conta manual.
  /^Cadastre um cartão ou uma conta/,
  /^Escolha um cartão/,
  /^Já existe uma conta com esse nome\./,
  /^O dia do pagamento precisa/,
  /^O saldo inicial precisa/,
  /^O tipo da conta precisa/,
  /^O nome da conta é muito longo\./,
  /^Conta não encontrada\. Escolha/,
  // Excluir lançamento (2026-12-11): importado não é excluível aqui.
  /^Lançamento importado do banco não pode ser excluído aqui\./,
  // Rodada 3 entrega 4: sessões por aparelho + troca de senha.
  /^Sua sessão (expirou|foi encerrada)/,
  /^Não foi possível confirmar sua sessão/,
  /^A senha atual está incorreta\./,
  /^A nova senha /,
  /^Informe a senha (atual|nova)/,
  /^Este é o aparelho atual/,
  /^O nome é muito longo/,
  /^O sobrenome é muito longo/,
  /^O e-mail é muito longo/,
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

/**
 * Falha transitória de banco (§8.16): timeout da fila do pool
 * (connection_limit=1, pool_timeout=20 — P2024), conexão fechada/
 * inalcançável (P1017/P1001/P1002) ou conexões demais (P2037).
 * Repetir depois que o pedido concorrente assenta costuma resolver;
 * a rota de sync devolve 503 nesses casos para o cliente repetir com
 * backoff, em vez de 500 definitivo. O código/mensagem técnicos
 * nunca vão para a tela — só decidem o status.
 */
const TRANSIENT_DB_CODES = new Set(['P2024', 'P1017', 'P1001', 'P1002', 'P2037']);

export function isTransientDbError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && TRANSIENT_DB_CODES.has(code)) return true;
  const message = err instanceof Error ? err.message : '';
  return /timed out fetching a new connection|server has closed the connection|too many connections|can't reach database/i.test(
    message,
  );
}

/** Registra o detalhe técnico no log do servidor (nunca na tela). */
export function logApiError(tag: string, err: unknown): void {
  console.error(tag, err);
}
