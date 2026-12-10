/**
 * Sessão por cookie assinado (HMAC-SHA256) — sem banco, sem JWT externo.
 *
 * Formato do cookie `df_session`: base64url(JSON {exp, uid}) + '.' + base64url(HMAC)
 * Usa WebCrypto (globalThis.crypto.subtle), que funciona no Edge Runtime
 * (middleware) e no Node.js — por isso NÃO usamos node:crypto aqui.
 *
 * Segurança:
 * - O segredo vem de SESSION_SECRET (nunca cai no código).
 * - O cookie é httpOnly + Secure (em produção) + SameSite=Lax.
 * - Validade: 7 dias. Sem segredo configurado, ninguém consegue entrar.
 * - `uid` é o id do usuário logado (linha `users`); as rotas validam a
 *   sessão desse usuário. Tokens antigos (emitidos antes da Tarefa 2, sem
 *   `uid`) continuam válidos até expirar e resolvem para o usuário único
 *   'default' — é a ponte da migração do login por passphrase para o
 *   login por usuário; expira sozinha em no máximo 7 dias.
 */

const COOKIE_NAME = 'df_session';
const SESSION_DAYS = 7;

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

export async function createSessionToken(userId: string): Promise<string> {
  const payload = JSON.stringify({
    exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
    uid: userId,
  });
  const payloadB64 = b64urlEncode(enc.encode(payload));
  const key = await hmacKey(getSecret());
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  return `${payloadB64}.${b64urlEncode(sig)}`;
}

/**
 * Devolve o id do usuário da sessão (`uid`), ou null quando o token é
 * inválido/expirado. Tokens antigos sem `uid` resolvem para 'default'
 * (ponte da migração — ver o comentário no topo do arquivo).
 */
export async function getSessionUserId(token: string | undefined | null): Promise<string | null> {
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
    };
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    return typeof payload.uid === 'string' && payload.uid ? payload.uid : 'default';
  } catch {
    return null;
  }
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  if (!token) return false;
  try {
    const [payloadB64, sigB64] = token.split('.');
    if (!payloadB64 || !sigB64) return false;
    const key = await hmacKey(getSecret());
    const valid = await crypto.subtle.verify('HMAC', key, b64urlDecode(sigB64), enc.encode(payloadB64));
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64))) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp > Date.now();
  } catch {
    return false;
  }
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; Max-Age=${SESSION_DAYS * 24 * 60 * 60}; SameSite=Lax${secure}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

export { COOKIE_NAME };
