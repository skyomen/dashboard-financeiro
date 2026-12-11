import { NextRequest, NextResponse } from 'next/server';
import { syncAllItems, syncItem } from '@/lib/pluggy/sync';
import {
  friendlyErrorMessage,
  isTransientDbError,
  logApiError,
} from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/pluggy/sync { itemId? }
 * Sync manual/forçado de um item (ou de todos, quando sem itemId).
 * Usado pelo auto-sync ao abrir (§8.15), pelos botões de sincronizar,
 * pelo onSuccess do widget Pluggy Connect e pelo webhook (de forma
 * assíncrona/best-effort). O sync pode demorar (varre contas,
 * transações dos últimos 6 meses e faturas); quem chama deve tratar
 * como operação longa. Sem credenciais ou sem os métodos do
 * repositório, devolve erro com o motivo amigável — nunca um sucesso
 * fingido.
 *
 * §8.17: falha transitória de banco (timeout da fila do pool com
 * connection_limit=1 concorrendo com o bootstrap — P2024 nos logs de
 * 11/dez 19:20) devolve 503, não 500: o cliente repete com backoff
 * (syncPluggyItem) e a tentativa não consome a janela do auto-sync.
 * A conferência de sessão já devolve 503 pelo mesmo motivo
 * (requireSession). Mensagem na tela continua amigável pt-BR; o
 * detalhe técnico fica só no log.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as { itemId?: string } | null;
  const itemId = typeof body?.itemId === 'string' ? body.itemId.trim() : '';
  try {
    if (itemId) {
      const result = await syncItem(itemId, 'default');
      return NextResponse.json({ ok: true, ...result });
    }
    const { results } = await syncAllItems('default');
    const failed = results.filter((r): r is { itemId: string; error: string } => 'error' in r);
    return NextResponse.json({ ok: failed.length === 0, results, failed: failed.length });
  } catch (err) {
    logApiError('[pluggy-sync] POST /api/pluggy/sync falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Falha na sincronização.') },
      { status: isTransientDbError(err) ? 503 : 500 },
    );
  }
}
