import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_NAME, verifySessionToken } from '@/lib/auth/session';

/**
 * Protege TODAS as rotas, exceto /login e as rotas de autenticação.
 * Sem sessão válida: páginas redirecionam para /login; chamadas de API
 * recebem 401. O deploy pode ser público na Vercel — o conteúdo continua
 * privado, só entra quem tem nome/e-mail + senha de usuário (a sessão
 * carrega o userId; a passphrase compartilhada deixou de ser o acesso
 * na Tarefa 2).
 */
export async function middleware(req: NextRequest) {
  const token = req.cookies.get(COOKIE_NAME)?.value;
  const ok = await verifySessionToken(token);

  if (ok) return NextResponse.next();

  const { pathname } = req.nextUrl;
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = '/login';
  loginUrl.searchParams.set('next', pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // O webhook da Pluggy é chamado pelo servidor da Pluggy (sem cookie de
  // sessão) e se autentica pela assinatura HMAC — por isso fica FORA do
  // middleware. A verificação da assinatura acontece na própria rota
  // (fail-closed em produção quando o segredo não está definido).
  // A rota de cron (§8.18, sincronização diária das 17h) é chamada pela
  // Vercel Cron, também sem cookie, e se autentica pelo CRON_SECRET
  // (Authorization: Bearer) na própria rota, fail-closed sem o segredo.
  matcher: ['/((?!login|api/auth|api/pluggy/webhook|api/cron/sync|_next/static|_next/image|favicon.ico).*)'],
};
