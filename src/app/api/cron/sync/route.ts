import { NextRequest, NextResponse } from 'next/server';
import { syncAllItems, syncItem } from '@/lib/pluggy/sync';
import { cronAuthDecision } from '@/lib/cron-auth';
import {
  friendlyErrorMessage,
  isTransientDbError,
  logApiError,
} from '@/lib/friendly-error';

/**
 * GET /api/cron/sync — sincronização diária das 17h (§8.18).
 *
 * Agendada em vercel.json ("0 20 * * *" UTC = 17:00
 * America/Sao_Paulo; o Brasil não tem horário de verão). A ideia é
 * pegar os dados assim que a coleta diária da fonte Open Finance
 * tiver acontecido, para o dado fresco já estar esperando quando o
 * Meykson abrir o app. NÃO substitui a sincronização ao abrir
 * (§8.15/§8.16) e não acelera a coleta da fonte (MeuPluggy coleta
 * 1×/24h e o item proxy não aceita atualização manual — §8.16):
 * ela só copia para o banco do app o que a fonte já coletou.
 *
 * Proteção: a Vercel Cron envia `Authorization: Bearer
 * <CRON_SECRET>` quando a variável existe no projeto. Sem o
 * segredo configurado a rota falha fechado (500, sem sincronizar);
 * com header errado, 401. Por isso ela fica fora do middleware de
 * sessão (ver src/middleware.ts), como o webhook da fonte.
 *
 * Reaproveita exatamente a mesma lógica do sync manual/auto-sync
 * (syncAllItems: conexões em sequência, respeitando a conexão
 * única do banco; upserts idempotentes). Item que falhar por erro
 * transitório é tentado de novo até 2 vezes com espera curta —
 * sem polling, uma vez por dia.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const preferredRegion = 'gru1';
// O sync varre contas/transações/faturas de cada conexão; no plano
// gratuito a função precisa de fôlego além do padrão curto.
export const maxDuration = 60;

const RETRY_DELAYS_MS = [2500, 6000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET(req: NextRequest) {
  const decision = cronAuthDecision(
    req.headers.get('authorization'),
    process.env.CRON_SECRET,
  );
  if (decision === 'missing-secret') {
    logApiError(
      '[cron-sync] CRON_SECRET não configurado na Vercel; sincronização das 17h não executada.',
      new Error('missing CRON_SECRET'),
    );
    return NextResponse.json(
      { error: 'Sincronização agendada ainda não configurada.' },
      { status: 500 },
    );
  }
  if (decision !== 'ok') {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  try {
    const { results } = await syncAllItems('default');
    // Retry transitório por item que falhou (mesma política do
    // cliente, §8.16): sync é idempotente, repetir é seguro.
    for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
      const failedIdx = results
        .map((r, i) => ('error' in r ? i : -1))
        .filter((i) => i >= 0);
      if (failedIdx.length === 0) break;
      await sleep(RETRY_DELAYS_MS[attempt]);
      for (const i of failedIdx) {
        const itemId = results[i].itemId;
        try {
          results[i] = await syncItem(itemId, 'default');
        } catch (err) {
          logApiError(`[cron-sync] item ${itemId} falhou no retry:`, err);
          results[i] = { itemId, error: 'Falha na sincronização.' };
        }
      }
    }
    const failed = results.filter((r) => 'error' in r).length;
    return NextResponse.json({
      ok: failed === 0,
      synced: results.length - failed,
      failed,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    logApiError('[cron-sync] GET /api/cron/sync falhou:', err);
    return NextResponse.json(
      { error: friendlyErrorMessage(err, 'Falha na sincronização.') },
      { status: isTransientDbError(err) ? 503 : 500 },
    );
  }
}
