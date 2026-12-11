import { NextRequest, NextResponse } from 'next/server';
import { issueSession } from '@/lib/auth/sessions';
import {
  checkLoginAllowed,
  clientIpFromRequest,
  recordLoginFailure,
  resetLoginFailures,
} from '@/lib/auth/rate-limit';
import { getRepository } from '@/lib/db/memory';
import { verifyPassword } from '@/lib/auth/password';
import { logApiError } from '@/lib/friendly-error';

/**
 * POST /api/auth/login { identifier, password }
 *
 * Login por usuário (Tarefa 2): o identificador aceita o nome completo
 * cadastrado (nome + sobrenome) OU o e-mail, sem diferenciar
 * maiúsculas/minúsculas; a senha é comparada com o hash bcryptjs
 * (users.passwordHash). A passphrase compartilhada (APP_PASSWORD_HASH)
 * NÃO é mais aceita — o código não a lê em lugar nenhum.
 *
 * Resposta de falha é genérica de propósito ("Nome, e-mail ou senha
 * incorretos."): não diz se o identificador existe ou se a senha existe.
 *
 * Rate limiting (P0 — auditoria 2026-12-09): 5 falhas por IP em 15 minutos
 * → 429 temporário. Ver src/lib/auth/rate-limit.ts.
 *
 * Compatibilidade: como a migração ainda pode não estar aplicada no banco
 * ao vivo, a falta das colunas novas (ou o banco fora do ar) vira 500
 * genérico amigável — nunca texto técnico e nunca trava a tela.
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

  const body = (await req.json().catch(() => null)) as {
    identifier?: string;
    password?: string;
  } | null;
  const identifier = (body?.identifier ?? '').trim();
  const password = body?.password ?? '';

  if (!identifier || !password) {
    await recordLoginFailure(ip);
    return NextResponse.json(
      { error: 'Nome, e-mail ou senha incorretos.' },
      { status: 401 },
    );
  }

  let user;
  try {
    user = await getRepository().findLoginUser(identifier);
  } catch (err) {
    // Banco fora do ar ou colunas da migração ainda não aplicadas.
    logApiError('[api/auth/login] busca do usuário falhou:', err);
    return NextResponse.json(
      { error: 'Login indisponível no momento. Tente de novo mais tarde.' },
      { status: 500 },
    );
  }

  const ok =
    user != null &&
    user.passwordHash != null &&
    (await verifyPassword(password, user.passwordHash));

  if (!ok || !user) {
    // Soma uma falha no rate limit (o bloqueio é por IP, não por senha).
    await recordLoginFailure(ip);
    // Resposta genérica de propósito — não diz se o usuário existe ou não.
    return NextResponse.json(
      { error: 'Nome, e-mail ou senha incorretos.' },
      { status: 401 },
    );
  }

  // Login certo zera as falhas desse IP.
  await resetLoginFailures(ip);

  // Sessão por aparelho (entrega 4): sid novo + registro em `sessions`
  // quando a tabela existe; antes da migração, cookie stateless como
  // antes e o registro nasce no primeiro bootstrap depois dela.
  const issued = await issueSession(user.id, req);
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', issued.cookie);
  return res;
}

export const dynamic = 'force-dynamic';
// Banco em sa-east-1 (São Paulo): a função roda em gru1 para cada
// consulta não pagar o RTT até outra região (connection_limit=1
// serializa as consultas do bootstrap — ver docs/port-v2-plan.md §8.17).
export const preferredRegion = 'gru1';

