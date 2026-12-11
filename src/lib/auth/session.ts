/**
 * Sessão por cookie assinado (HMAC-SHA256).
 *
 * Formato do cookie `df_session`:
 * base64url(JSON {exp, uid, sid}) + '.' + base64url(HMAC)
 * Usa WebCrypto (globalThis.crypto.subtle), que funciona no Edge Runtime
 * (middleware) e no Node.js — por isso NÃO usamos node:crypto aqui.
 *
 * - `uid` é o id do usuário logado (linha `users`).
 * - `sid` é o id aleatório forte da sessão DESTE aparelho (rodada 3,
 *   entrega 4). O banco guarda só o hash SHA-256 do sid (tabela
 *   `sessions`, ver src/lib/auth/sessions.ts) — é isso que permite
 *   listar os aparelhos e desconectar um deles de verdade. A validação
 *   contra o banco acontece no servidor (requireSession), nunca no
 *   middleware edge (sem Prisma no edge): aqui só assinatura/expiração.
 * - Tokens legados sem `sid` (emitidos antes da entrega 4) continuam
 *   válidos até expirar; no primeiro bootstrap autenticado com a tabela
 *   `sessions` presente eles ganham registro + cookie rotacionado
 *   (upgrade transparente, ver sessions.ts). Tokens ainda mais antigos,
 *   sem `uid` (época da passphrase), resolvem para 'default'.
 *
 * Segurança:
 * - O segredo vem de SESSION_SECRET (nunca cai no código).
 * - O cookie é httpOnly + Secure (em produção) + SameSite=Lax.
 * - Validade: 7 dias. Sem segredo configurado, ninguém consegue entrar.
 */

const COOKIE_NAME = 'df_session';
export const SESSION_DAYS = 7;
export const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const enc = new TextEncoder();

function b64urlEncode(bytes: ArrayBuffer | Uint8Array): string {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  buf.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function getSecret(): string {
  const s = process.env.SESSION_SECRET || '';
  if (!s) throw new Error('SESSION_SECRET não configurada. Defina-a no .env.local ou na Vercel.');
  return s;
}

/** Novo id de sessão: 32 bytes aleatórios (256 bits), base64url. */
export function generateSid(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return b64urlEncode(bytes);
}

export async function createSessionToken(userId: string, sid?: string): Promise<string> {
  const payload = JSON.stringify({
    exp: Date.now() + SESSION_MS,
    uid: userId,
    ...(sid ? { sid } : {}),
  });
  const payloadB64 = b64urlEncode(enc.encode(payload));
  const key = await hmacKey(getSecret());
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  return `${payloadB64}.${b64urlEncode(sig)}`;
}

/** Conteúdo validado do token (assinatura + expiração já conferidas). */
export interface SessionTokenPayload {
  userId: string;
  /** Id da sessão deste aparelho; null = token legado (sem sid). */
  sid: string | null;
  exp: number;
}

/**
 * Valida assinatura e expiração e devolve o conteúdo, ou null quando o
 * token é inválido/expirado. NÃO consulta o banco — revogação por
 * aparelho é conferida no servidor (requireSession em sessions.ts).
 */
export async function parseSessionToken(
  token: string | undefined | null,
): Promise<SessionTokenPayload | null> {
  if (!token) return null;
  try {
    const [payloadB64, sigB64] = token.split('.');
    if (!payloadB64 || !sigB64) return null;
    const key = await hmacKey(getSecret());
    const valid = await crypto.subtle.verify('HMAC', key, b64urlDecode(sigB64), enc.encode(payloadB64));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64))) as {
      exp?: number;
      uid?: string;
      sid?: string;
    };
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    return {
      userId: typeof payload.uid === 'string' && payload.uid ? payload.uid : 'default',
      sid: typeof payload.sid === 'string' && payload.sid ? payload.sid : null,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Devolve o id do usuário da sessão (`uid`), ou null quando o token é
 * inválido/expirado. Tokens antigos sem `uid` resolvem para 'default'.
 */
export async function getSessionUserId(token: string | undefined | null): Promise<string | null> {
  const payload = await parseSessionToken(token);
  return payload?.userId ?? null;
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  return (await parseSessionToken(token)) !== null;
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; Max-Age=${SESSION_DAYS * 24 * 60 * 60}; SameSite=Lax${secure}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

export { COOKIE_NAME };
