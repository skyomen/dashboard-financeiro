import { NextRequest, NextResponse } from 'next/server';
import { syncAllItems, syncItem } from '@/lib/pluggy/sync';
import { friendlyErrorMessage, logApiError } from '@/lib/friendly-error';
import { requireSession } from '@/lib/auth/sessions';

/**
 * POST /api/pluggy/sync { itemId? }
 * Sync manual/forçado de um item (ou de todos, quando sem itemId).
 * Usado pelo onSuccess do widget Pluggy Connect e pelo webhook (de forma
 * assíncrona/best-effort). O sync pode demorar (varre contas, transações
 * dos últimos 6 meses e faturas); quem chama deve tratar como operação
 * longa. Sem credenciais Pluggy ou sem os métodos do repositório, devolve
 * 500 com o motivo — nunca um sucesso fingido.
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
      { status: 500 },
    );
  }
}
