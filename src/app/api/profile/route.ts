import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { UserProfile } from '@/lib/types';

/**
 * GET /api/profile — perfil do usuário (foto + nome de exibição + nome de
 * usuário + empresa). Sem perfil, todos os campos são null.
 * PATCH — atualiza o perfil (patch parcial; `null` limpa nome de usuário,
 * empresa ou foto). Rejeita nome vazio e foto inválida ou grande demais.
 *
 * Protegida por sessão (middleware: sem cookie válido, 401) e com escopo
 * de usuário único — o provedor resolve o usuário 'default', como nas
 * demais rotas (ver src/lib/db/prisma.ts, ensureDefaultUser).
 *
 * Erros de banco (ex.: colunas ainda não aplicadas no Supabase) devolvem
 * mensagem genérica amigável; o detalhe técnico vai só para o log do
 * servidor, nunca para a tela.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const profile = await getFinanceProvider().getProfile();
    return NextResponse.json({ profile });
  } catch (err) {
    console.error('[api/profile] GET falhou:', err);
    return NextResponse.json(
      { error: 'Não foi possível carregar o perfil.' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<UserProfile>;
    const profile = await getFinanceProvider().updateProfile({
      displayName: body.displayName,
      username: body.username,
      company: body.company,
      photoUrl: body.photoUrl,
    });
    return NextResponse.json({ profile });
  } catch (err) {
    console.error('[api/profile] PATCH falhou:', err);
    // Item 14: validação amigável passa (400); o resto vira o genérico (500).
    const message = friendlyErrorMessage(err, 'Não foi possível salvar o perfil.');
    const status = message === 'Não foi possível salvar o perfil.' ? 500 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
