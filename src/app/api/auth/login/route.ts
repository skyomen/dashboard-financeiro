import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSessionToken, sessionCookie } from '@/lib/auth/session';

/**
 * POST /api/auth/login { password }
 * Compara o hash SHA-256 da senha com APP_PASSWORD_HASH usando
 * timingSafeEqual (comparação em tempo constante — não vaza por timing).
 * Em dev, aceita APP_PASSWORD em texto puro como alternativa (nunca na Vercel).
 */
export async function POST(req: NextRequest) {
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
    return NextResponse.json(
      { error: 'Login não configurado: defina APP_PASSWORD_HASH no ambiente.' },
      { status: 500 },
    );
  }

  if (!ok) {
    // Resposta genérica de propósito — não diz se a senha existe ou não.
    return NextResponse.json({ error: 'Senha incorreta.' }, { status: 401 });
  }

  const token = await createSessionToken();
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', sessionCookie(token));
  return res;
}
