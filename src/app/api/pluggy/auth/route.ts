import { NextResponse } from 'next/server';
import { getApiKey } from '@/lib/pluggy/client';

/**
 * POST /api/pluggy/auth
 * Troca CLIENT_ID/CLIENT_SECRET por uma apiKey da Pluggy (válida 2h).
 * A apiKey fica SOMENTE no servidor (cache em memória) — esta rota devolve
 * apenas { ok: true } e nunca expõe a chave na resposta.
 */
export async function POST() {
  try {
    await getApiKey();
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao autenticar na Pluggy.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
