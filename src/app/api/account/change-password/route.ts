import { NextRequest, NextResponse } from 'next/server';
import { hashPassword, validatePassword, verifyPassword } from '@/lib/auth/password';
import {
  checkLoginAllowed,
  clientIpFromRequest,
  recordLoginFailure,
  resetLoginFailures,
} from '@/lib/auth/rate-limit';
import { issueSession, requireSession, revokeOtherSessions } from '@/lib/auth/sessions';
import { getRepository } from '@/lib/db/memory';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';

/**
 * POST /api/account/change-password { currentPassword, newPassword,
 * newPasswordConfirm } — troca de senha na tela Segurança (rodada 3,
 * entrega 4).
 *
 * - Exige sessão válida (middleware + requireSession: aparelho
 *   revogado não troca senha).
 * - Confere a senha atual com bcrypt, aplica as mesmas regras do
 *   onboarding à nova (mín. 8, maiúscula, minúscula, número, especial)
 *   e grava só o hash novo. Senha/hash nunca vão para log.
 * - Rate limiting no mesmo padrão do login (5 falhas/IP/15min),
 *   contador próprio ('change-password'): errar a senha atual aqui
 *   não bloqueia o login, e vice-versa.
 * - Sucesso revoga as OUTRAS sessões (os outros aparelhos voltam para
 *   o login) e rotaciona a atual: sid novo + cookie novo, revogando o
 *   registro antigo deste aparelho. Antes da migração de sessões, a
 *   senha troca do mesmo jeito e `sessionsEnabled: false` diz à tela
 *   que ainda não há registro por aparelho para revogar.
 * - Erros sempre amigáveis em pt-BR, sem interno.
 */
export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';


const RATE_SCOPE = 'change-password';

export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const ip = clientIpFromRequest(req);
  const limit = await checkLoginAllowed(ip, RATE_SCOPE);
  if (!limit.allowed) {
    const res = NextResponse.json(
      { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
      { status: 429 },
    );
    res.headers.set('Retry-After', String(limit.retryAfterSeconds));
    return res;
  }

  const body = (await req.json().catch(() => null)) as {
    currentPassword?: string;
    newPassword?: string;
    newPasswordConfirm?: string;
  } | null;
  const currentPassword = body?.currentPassword ?? '';
  const newPassword = body?.newPassword ?? '';
  const newPasswordConfirm = body?.newPasswordConfirm ?? '';

  const fail = async (message: string, status: number, countFailure = false) => {
    if (countFailure) await recordLoginFailure(ip, RATE_SCOPE);
    return NextResponse.json({ error: message }, { status });
  };

  if (!currentPassword) return fail('Informe a senha atual.', 400);
  if (!newPassword) return fail('Informe a senha nova.', 400);
  if (newPassword !== newPasswordConfirm) {
    return fail('As senhas não coincidem.', 400);
  }
  if (newPassword === currentPassword) {
    return fail('A nova senha precisa ser diferente da senha atual.', 400);
  }
  try {
    validatePassword(newPassword);
  } catch (err) {
    return fail(
      friendlyErrorMessage(err, 'A nova senha não cumpre as regras.'),
      400,
    );
  }

  try {
    const user = await getRepository().getLoginUserById(auth.userId);
    if (!user?.passwordHash) {
      return fail('Defina uma senha primeiro, no primeiro acesso.', 409);
    }
    const currentOk = await verifyPassword(currentPassword, user.passwordHash);
    if (!currentOk) {
      return fail('A senha atual está incorreta.', 400, true);
    }

    const hash = await hashPassword(newPassword);
    const updated = await getRepository().updatePasswordHash(auth.userId, hash);
    if (!updated) {
      return fail('Não foi possível trocar a senha. Tente de novo.', 500);
    }
  } catch (err) {
    logApiError('[api/account/change-password] falhou:', err);
    return NextResponse.json(
      { error: 'Não foi possível trocar a senha. Tente de novo.' },
      { status: 500 },
    );
  }

  await resetLoginFailures(ip, RATE_SCOPE);

  // Rotaciona a sessão atual (sid novo) e revoga todas as outras —
  // inclusive o registro antigo deste aparelho. A ordem importa:
  // emite a nova primeiro, depois revoga as demais mantendo a nova.
  const issued = await issueSession(auth.userId, req);
  let sessionsEnabled = issued.enabled;
  try {
    const revoked = await revokeOtherSessions(auth.userId, issued.sessionId);
    sessionsEnabled = sessionsEnabled || revoked.enabled;
  } catch (err) {
    // A senha já trocou; falhar ao revogar não desfaz isso. O log
    // registra e a tela não promete o que não aconteceu.
    logApiError('[api/account/change-password] revogar outras sessões falhou:', err);
    sessionsEnabled = false;
  }

  const res = NextResponse.json({ ok: true, sessionsEnabled });
  res.headers.set('Set-Cookie', issued.cookie);
  return res;
}
