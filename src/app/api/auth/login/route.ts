import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSessionToken, sessionCookie } from '@/lib/auth/session';
import {
  checkLoginAllowed,
  clientIpFromRequest,
  recordLoginFailure,
  resetLoginFailures,
} from '@/lib/auth/rate-limit';

/**
 * POST /api/auth/login { password }
 * Compara o hash SHA-256 da senha com APP_PASSWORD_HASH usando
 * timingSafeEqual (comparação em tempo constante — não vaza por timing).
 * Em dev, aceita APP_PASSWORD em texto puro como alternativa (nunca na Vercel).
 *
 * Rate limiting (P0 — auditoria 2026-12-09): 5 falhas por IP em 15 minutos
 * → 429 temporário. Ver src/lib/auth/rate-limit.ts (Upstash Redis
 * recomendado; fallback em memória é paliativo em serverless).
 */
export async function POST(req: NextRequest) {
  const ip = clientIpFromRequest(req);
  const limit = await checkLoginAllowed(ip);
  if (!limit.allowed) {
    const res = NextResponse.json(
      { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
      { status: 429 },
    );
    res.headers.set('Retry-After', String(limit.retryAfterSeconds));
    return res;
  }

  const body = (await req.json().catch(() => null)) as { password?: string } | null;
  const password = body?.password ?? '';

  const expectedHash = process.env.APP_PASSWORD_HASH || '';
  const plainFallback = process.env.APP_PASSWORD || '';

  let ok = false;
  if (expectedHash) {
    const given = createHash('sha256').update(password).digest();
    const expected = Buffer.from(expectedHash, 'hex');
    ok = expected.length === given.length && timingSafeEqual(expected, given);
  } else if (plainFallback) {
    const given = createHash('sha256').update(password).digest();
    const expected = createHash('sha256').update(plainFallback).digest();
    ok = timingSafeEqual(expected, given);
  } else {
    // Item 14: a dica de configuração é detalhe de servidor, não vai à tela.
    console.error('[api/auth/login] APP_PASSWORD_HASH não definido no ambiente.');
    return NextResponse.json(
      { error: 'Login indisponível no momento. Tente de novo mais tarde.' },
      { status: 500 },
    );
  }

  if (!ok) {
    // Soma uma falha no rate limit (o bloqueio é por IP, não por senha).
    await recordLoginFailure(ip);
    // Resposta genérica de propósito — não diz se a senha existe ou não.
    return NextResponse.json({ error: 'Senha incorreta.' }, { status: 401 });
  }

  // Login certo zera as falhas desse IP.
  await resetLoginFailures(ip);

  const token = await createSessionToken();
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', sessionCookie(token));
  return res;
}
