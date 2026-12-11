import { NextRequest, NextResponse } from 'next/server';
import { getFinanceProvider } from '@/lib/data';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import type { UserProfile } from '@/lib/types';
import { requireSession } from '@/lib/auth/sessions';

/**
 * GET /api/profile — perfil do usuário (nome + sobrenome + e-mail + foto
 * + se já tem senha). Sem perfil, os campos são null.
 * PATCH — atualiza o perfil (patch parcial; `null` limpa a foto). Rejeita
 * nome/sobrenome/e-mail vazios ou e-mail inválido e foto inválida/grande
 * demais com 400.
 *
 * Protegida por sessão (middleware: sem cookie válido, 401) e com escopo
 * de usuário único — o provedor resolve o usuário 'default', como nas
 * demais rotas (ver src/lib/db/prisma.ts, ensureDefaultUser). Os dados
 * financeiros continuam sendo os da casa (userId 'default'), mesmo que a
 * sessão carregue outro userId — a identidade de login não separa os
 * dados financeiros (ver docs/port-v2-plan.md §8, Tarefa 2).
 *
 * Erros de banco (ex.: colunas ainda não aplicadas no Supabase) devolvem
 * mensagem genérica amigável; o detalhe técnico vai só para o log do
 * servidor, nunca para a tela.
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


export async function GET(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const profile = await getFinanceProvider().getProfile();
    return NextResponse.json({ profile });
  } catch (err) {
    logApiError('[api/profile] GET falhou:', err);
    return NextResponse.json(
      { error: 'Não foi possível carregar o perfil.' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const body = (await req.json()) as Partial<UserProfile>;
    const profile = await getFinanceProvider().updateProfile({
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      photoUrl: body.photoUrl,
    });
    return NextResponse.json({ profile });
  } catch (err) {
    logApiError('[api/profile] PATCH falhou:', err);
    // Item 14: validação amigável passa (400); o resto vira o genérico (500).
    const message = friendlyErrorMessage(err, 'Não foi possível salvar o perfil.');
    const status = message === 'Não foi possível salvar o perfil.' ? 500 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
