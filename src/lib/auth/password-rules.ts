/**
 * Regras da senha de acesso (Tarefa 2) — módulo client-safe: só rótulos
 * e testes (regex), sem bcrypt. O hash mora em src/lib/auth/password.ts
 * (server-only). Usado pelo checklist ao vivo do onboarding e do
 * primeiro acesso, e pela validação no servidor.
 */

/** Uma regra da senha: rótulo em pt-BR (vai para a tela) + teste. */
export interface PasswordRule {
  id: string;
  label: string;
  test: (password: string) => boolean;
}

export const PASSWORD_RULES: PasswordRule[] = [
  { id: 'length', label: 'Mínimo de 8 caracteres', test: (p) => p.length >= 8 },
  { id: 'upper', label: 'Pelo menos 1 letra maiúscula', test: (p) => /[A-Z]/.test(p) },
  { id: 'lower', label: 'Pelo menos 1 letra minúscula', test: (p) => /[a-z]/.test(p) },
  { id: 'digit', label: 'Pelo menos 1 número', test: (p) => /[0-9]/.test(p) },
  {
    id: 'special',
    label: 'Pelo menos 1 caractere especial',
    test: (p) => /[^A-Za-z0-9]/.test(p),
  },
];

/** Regras ainda não cumpridas pela senha (vazio = senha válida). */
export function passwordIssues(password: string): PasswordRule[] {
  return PASSWORD_RULES.filter((r) => !r.test(password));
}

/** Normaliza e-mail para comparação e chave: trim + minúsculas. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Normaliza nome: trim + espaços internos colapsados. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Nome completo para exibição e para o login por nome. */
export function fullName(firstName: string, lastName: string): string {
  return normalizeName(`${firstName} ${lastName}`);
}

/** E-mail válido? Checagem simples (formato), sem inventar regra. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
