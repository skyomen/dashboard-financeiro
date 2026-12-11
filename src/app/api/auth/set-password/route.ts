import { NextRequest, NextResponse } from 'next/server';
import { issueSession, requireSession } from '@/lib/auth/sessions';
import { getRepository } from '@/lib/db/memory';
import { hashPassword, validatePassword } from '@/lib/auth/password';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';

/**
 * POST /api/auth/set-password — define a senha de quem está logado mas
 * ainda não tem uma (Tarefa 2).
 *
 * Usado pelo onboarding dentro do app: quando a sessão é antiga (token
 * sem `uid`, da época da passphrase) ou o usuário entrou sem senha, o
 * onboarding exige a etapa da senha antes de entrar — e é esta rota que
 * a grava. Só funciona para quem AINDA NÃO tem senha; quem já tem uma
 * recebe 409 (a troca de quem já tem uma é em Segurança:
 * POST /api/account/change-password).
 *
 * A rota fica fora do matcher do middleware (tudo em /api/auth/* fica),
 * por isso verifica a sessão aqui mesmo, dentro da rota — inclusive a
 * revogação por aparelho (requireSession, entrega 4). Ao definir a
 * senha, a sessão é rotacionada (sid novo + registro) como no login.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const userId = auth.userId;

  const body = (await req.json().catch(() => null)) as {
    password?: string;
    passwordConfirm?: string;
  } | null;
  const password = body?.password ?? '';
  const passwordConfirm = body?.passwordConfirm ?? '';

  try {
    let user = await getRepository().getLoginUserById(userId);
    if (!user) {
      // Linha ainda não existe (sessão antiga, antes do primeiro uso do
      // banco): cria a linha do usuário antes de definir a senha.
      await getRepository().updateProfile(userId, {});
      user = await getRepository().getLoginUserById(userId);
    }
    if (user?.passwordHash) {
      return NextResponse.json(
        { error: 'Você já tem uma senha definida.' },
        { status: 409 },
      );
    }
    if (password !== passwordConfirm) {
      return NextResponse.json({ error: 'As senhas não coincidem.' }, { status: 400 });
    }
    validatePassword(password);

    const hash = await hashPassword(password);
    const set = await getRepository().setPasswordIfUnset(userId, hash);
    if (!set) {
      return NextResponse.json(
        { error: 'Você já tem uma senha definida.' },
        { status: 409 },
      );
    }
    const issued = await issueSession(userId, req);
    const res = NextResponse.json({ ok: true });
    res.headers.set('Set-Cookie', issued.cookie);
    return res;
  } catch (err) {
    const message = friendlyErrorMessage(
      err,
      'Não foi possível definir a senha. Tente de novo.',
    );
    if (message === 'Não foi possível definir a senha. Tente de novo.') {
      logApiError('[api/auth/set-password] falhou:', err);
      return NextResponse.json({ error: message }, { status: 500 });
    }
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

