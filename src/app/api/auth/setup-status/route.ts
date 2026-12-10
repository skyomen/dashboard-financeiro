import { NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/memory';
import { logApiError } from '@/lib/friendly-error';

/**
 * GET /api/auth/setup-status — diz se o app ainda precisa do primeiro
 * acesso (nenhum usuário com senha definida). Pública (rota /api/auth/*,
 * fora do middleware), como a tela de login precisa antes de decidir
 * entre o formulário de login e o fluxo de configuração.
 *
 * Banco fora do ar ou migração ainda não aplicada: devolve
 * `{ needsSetup: false, unavailable: true }` — a tela de login mostra o
 * formulário normal e o erro amigável aparece só na tentativa de entrar.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const needsSetup = !(await getRepository().hasAnyPassword());
    return NextResponse.json({ needsSetup });
  } catch (err) {
    logApiError('[api/auth/setup-status] falhou:', err);
    return NextResponse.json({ needsSetup: false, unavailable: true });
  }
}
