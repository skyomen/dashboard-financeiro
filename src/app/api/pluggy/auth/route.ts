import { NextResponse } from 'next/server';
import { getApiKey } from '@/lib/pluggy/client';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';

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
    logApiError('[api/pluggy/auth] POST falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Não foi possível conectar ao banco agora. Tente de novo.') },
      { status: 500 },
    );
  }
}
