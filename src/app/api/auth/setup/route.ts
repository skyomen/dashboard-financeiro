import { NextRequest, NextResponse } from 'next/server';
import { issueSession } from '@/lib/auth/sessions';
import {
  checkLoginAllowed,
  clientIpFromRequest,
  recordLoginFailure,
  resetLoginFailures,
} from '@/lib/auth/rate-limit';
import { getRepository } from '@/lib/db/memory';
import { getFinanceProvider } from '@/lib/data';
import { DEFAULT_USER_ID } from '@/lib/db/prisma';
import { validateProfilePatch } from '@/lib/profile';
import { hashPassword, validatePassword } from '@/lib/auth/password';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';

/**
 * POST /api/auth/setup — primeiro acesso (Tarefa 2).
 *
 * Cria a conta do PRIMEIRO usuário: atualiza a linha 'default' existente
 * (nome, sobrenome, e-mail, foto) e define a primeira senha (hash
 * bcryptjs). Não cria linha nova: todos os dados financeiros já têm
 * userId = 'default' e continuam acessíveis.
 *
 * Só funciona enquanto NENHUM usuário tem senha definida — depois da
 * primeira senha, a rota recusa (409) e o caminho passa a ser a tela de
 * login. É o bootstrap que substitui a passphrase compartilhada: o
 * código não aceita mais APP_PASSWORD_HASH como login.
 *
 * Pública (rota /api/auth/*, fora do middleware), com o mesmo rate
 * limiting do login. Erros sempre amigáveis em pt-BR; detalhe técnico
 * só no log do servidor.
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

  const fail = async (message: string, status: number) => {
    await recordLoginFailure(ip);
    return NextResponse.json({ error: message }, { status });
  };

  const body = (await req.json().catch(() => null)) as {
    firstName?: string;
    lastName?: string;
    email?: string;
    photoUrl?: string | null;
    password?: string;
    passwordConfirm?: string;
  } | null;

  try {
    if (await getRepository().hasAnyPassword()) {
      return fail('A conta já tem uma senha definida. Use a tela de login.', 409);
    }
  } catch (err) {
    logApiError('[api/auth/setup] verificação de senha falhou:', err);
    return NextResponse.json(
      { error: 'Não foi possível concluir a configuração. Tente de novo mais tarde.' },
      { status: 500 },
    );
  }

  const password = body?.password ?? '';
  const passwordConfirm = body?.passwordConfirm ?? '';

  try {
    const valid = validateProfilePatch({
      firstName: body?.firstName,
      lastName: body?.lastName,
      email: body?.email,
      photoUrl: body?.photoUrl,
    });
    if (password !== passwordConfirm) {
      return fail('As senhas não coincidem.', 400);
    }
    validatePassword(password);

    await getFinanceProvider().updateProfile(valid);
    const hash = await hashPassword(password);
    const set = await getRepository().setPasswordIfUnset(DEFAULT_USER_ID, hash);
    if (!set) {
      // Corrida: outra pessoa definiu a senha entre a checagem e a gravação.
      return fail('A conta já tem uma senha definida. Use a tela de login.', 409);
    }
  } catch (err) {
    const message = friendlyErrorMessage(
      err,
      'Não foi possível concluir a configuração. Tente de novo mais tarde.',
    );
    const status = message === 'Não foi possível concluir a configuração. Tente de novo mais tarde.'
      ? 500
      : 400;
    if (status === 500) logApiError('[api/auth/setup] falhou:', err);
    return fail(message, status);
  }

  await resetLoginFailures(ip);
  const issued = await issueSession(DEFAULT_USER_ID, req);
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', issued.cookie);
  return res;
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

