/**
 * Rate limiting do login — P0 (auditoria de segurança 2026-12-09, achado C1).
 *
 * O login é uma senha única compartilhada atrás de uma URL pública (a Vercel
 * emite certificado TLS e o subdomínio *.vercel.app aparece nos logs públicos
 * de Certificate Transparency — "link não divulgado" não é proteção). Sem
 * limite de tentativas, um atacante pode testar senhas indefinidamente.
 *
 * Política: 5 falhas por IP em 15 minutos → bloqueio temporário (429 com
 * Retry-After). O contador só soma FALHAS; login com sucesso zera o IP.
 *
 * Armazenamento:
 * - Recomendado: Upstash Redis (REST), que sobrevive entre invocações
 *   serverless e é compartilhado entre instâncias. Configure
 *   UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN (Vercel Marketplace →
 *   Upstash, ou https://console.upstash.com). Não precisa de SDK: usa a API
 *   REST via fetch.
 * - Fallback: mapa em memória, marcado como PALIATIVO — ele some a cada
 *   restart/invocação fria e não é compartilhado entre instâncias da Vercel.
 *   Em produção sem Upstash, o limite protege pouco; trate como temporário.
 */

const MAX_FAILS = 5;
const WINDOW_SECONDS = 15 * 60;

export interface RateLimitResult {
  allowed: boolean;
  /** Segundos até poder tentar de novo (0 quando liberado). */
  retryAfterSeconds: number;
}

/** Extrai o IP do cliente (na Vercel, x-forwarded-for é definido pela plataforma). */
export function clientIpFromRequest(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'unknown';
}

function upstashConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

/** Chamada mínima à API REST do Upstash Redis. Retorna `result` ou null em erro. */
async function upstashCommand(
  path: string,
  method: 'GET' | 'POST' = 'POST',
): Promise<unknown | null> {
  const base = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  try {
    const res = await fetch(`${base}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      // O rate limit não pode travar o login se o Redis estiver fora do ar.
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { result?: unknown } | null;
    return json?.result ?? null;
  } catch {
    return null;
  }
}

// ── Backend Upstash Redis ──────────────────────────────────────────────

async function upstashCheck(ip: string): Promise<RateLimitResult> {
  const key = `login:fail:${ip}`;
  const [countRaw, ttlRaw] = await Promise.all([
    upstashCommand(`get/${encodeURIComponent(key)}`, 'GET'),
    upstashCommand(`ttl/${encodeURIComponent(key)}`, 'GET'),
  ]);
  const count = typeof countRaw === 'string' ? Number(countRaw) : Number(countRaw ?? 0);
  if (Number.isFinite(count) && count >= MAX_FAILS) {
    const ttl = typeof ttlRaw === 'number' ? ttlRaw : WINDOW_SECONDS;
    return { allowed: false, retryAfterSeconds: Math.max(1, ttl) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

async function upstashRecordFailure(ip: string): Promise<void> {
  const key = `login:fail:${ip}`;
  const count = await upstashCommand(`incr/${encodeURIComponent(key)}`);
  // Primeira falha da janela: define a expiração (janela fixa de 15 min).
  if (count === 1 || count === '1') {
    await upstashCommand(`expire/${encodeURIComponent(key)}/${WINDOW_SECONDS}`);
  }
}

async function upstashReset(ip: string): Promise<void> {
  await upstashCommand(`del/${encodeURIComponent(`login:fail:${ip}`)}`);
}

// ── Backend em memória (PALIATIVO — ver comentário no topo) ───────────

const memoryFails = new Map<string, number[]>();

function memoryPrune(ip: string, now: number): number[] {
  const cutoff = now - WINDOW_SECONDS * 1000;
  const kept = (memoryFails.get(ip) ?? []).filter((t) => t > cutoff);
  if (kept.length === 0) memoryFails.delete(ip);
  else memoryFails.set(ip, kept);
  return kept;
}

function memoryCheck(ip: string): RateLimitResult {
  const fails = memoryPrune(ip, Date.now());
  if (fails.length >= MAX_FAILS) {
    const retryAfter = Math.ceil(
      (fails[0] + WINDOW_SECONDS * 1000 - Date.now()) / 1000,
    );
    return { allowed: false, retryAfterSeconds: Math.max(1, retryAfter) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function memoryRecordFailure(ip: string): void {
  const fails = memoryPrune(ip, Date.now());
  fails.push(Date.now());
  memoryFails.set(ip, fails);
}

function memoryReset(ip: string): void {
  memoryFails.delete(ip);
}

// ── API pública ───────────────────────────────────────────────────────

export async function checkLoginAllowed(ip: string): Promise<RateLimitResult> {
  if (upstashConfigured()) return upstashCheck(ip);
  return memoryCheck(ip);
}

export async function recordLoginFailure(ip: string): Promise<void> {
  if (upstashConfigured()) {
    await upstashRecordFailure(ip);
    return;
  }
  memoryRecordFailure(ip);
}

export async function resetLoginFailures(ip: string): Promise<void> {
  if (upstashConfigured()) {
    await upstashReset(ip);
    return;
  }
  memoryReset(ip);
}
