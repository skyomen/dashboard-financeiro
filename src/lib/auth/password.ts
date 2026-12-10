/**
 * Senha de acesso por usuário (Tarefa 2 da rodada de correção) — server-only.
 *
 * Regras (ver src/lib/auth/password-rules.ts, client-safe): mínimo 8
 * caracteres, pelo menos 1 letra maiúscula, 1 minúscula, 1 número e 1
 * caractere especial.
 *
 * Hash com bcryptjs (puro JS, sem build nativo), 10 rounds. O hash nunca
 * sai do servidor e nunca é impresso em log.
 */
import bcrypt from 'bcryptjs';
import { passwordIssues } from './password-rules';

export { fullName, isValidEmail, normalizeEmail, normalizeName } from './password-rules';
export { PASSWORD_RULES, passwordIssues } from './password-rules';
export type { PasswordRule } from './password-rules';

/** Rounds do bcrypt — 10 é o padrão recomendado para senha de login. */
const BCRYPT_ROUNDS = 10;

/**
 * Valida a senha e lança erro amigável (pt-BR, com a regra exata) quando
 * alguma regra falha. A mensagem passa pela lista de mensagens amigáveis
 * (src/lib/friendly-error.ts) e pode ir para a tela.
 */
export function validatePassword(password: string): void {
  const missing = passwordIssues(password);
  if (missing.length > 0) {
    throw new Error(`A senha precisa ter: ${missing.map((r) => r.label.toLowerCase()).join(', ')}.`);
  }
}

/** Gera o hash bcryptjs da senha (10 rounds). */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/** Compara a senha em texto com o hash guardado (tempo constante). */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
