import { NextRequest, NextResponse } from 'next/server';
import { WEBHOOK_SIGNATURE_HEADER, verifyWebhookSignature } from 'pluggy-sdk';
import { fetchItemInfo } from '@/lib/pluggy/client';
import { syncItem } from '@/lib/pluggy/sync';
import { getRepository } from '@/lib/db/memory';

/**
 * POST /api/pluggy/webhook — recebe eventos da Pluggy para re-sincronizar.
 *
 * Assinatura CONFIRMADA na documentação atual da Pluggy
 * (https://docs.pluggy.ai/docs/developer-tools/webhook-security + SDK
 * `pluggy-sdk@0.98`, `verifyWebhookSignature`):
 *   - Header: `X-Pluggy-Signature` (constante `WEBHOOK_SIGNATURE_HEADER` =
 *     `'x-pluggy-signature'`; o nome antigo estava certo, o FORMATO não).
 *   - Formato: `t=<unix seconds>,v1=<hmac hex>`; `v1` é o HMAC-SHA256 da
 *     string `"<t>.<corpo cru>"` com o segredo INCLUINDO o prefixo `whsec_`.
 *   - `t` é anti-replay: rejeita com mais de 5 min de diferença do relógio.
 *   - O código anterior fazia HMAC só do corpo cru, sem `t.` e sem checar
 *     o timestamp — nenhuma assinatura real da Pluggy passaria nele.
 *   - Sem `PLUGGY_WEBHOOK_SECRET` definida, a rota FALHA FECHADO em
 *     produção (500 — nunca aceita eventos sem verificar). Em dev local,
 *     aceita sem verificar e registra aviso (somente dev — nunca deixe
 *     assim em produção). O segredo antigo pode ser passado em
 *     `PLUGGY_WEBHOOK_SECRET_OLD` durante rotação.
 *
 * Payload (https://mcp.pluggy.ai/en/docs/developer-tools/webhooks-ref):
 * `{ event, eventId, itemId, clientId, triggeredBy, clientUserId, error? }`
 * Eventos tratados: `item/created`, `item/updated`, `item/error`,
 * `item/deleted`, `item/login_succeeded`, `item/waiting_user_input`,
 * `item/waiting_user_action`, `transactions/created|updated|deleted`.
 *
 * Resposta: 2XX imediato (a Pluggy espera até 8s); o trabalho pesado
 * (sync) roda em segundo plano, best-effort, com erro só no log. Next 14
 * não tem `after()`/`waitUntil` nas rotas — em serverless (Vercel) o
 * processo pode ser congelado após a resposta; se o sync por webhook
 * passar a falhar em produção, mover para fila/cron.
 */

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const USER_ID = 'default';

interface PluggyWebhookEvent {
  event?: string;
  eventId?: string;
  itemId?: string;
  clientId?: string;
  clientUserId?: string;
  triggeredBy?: string;
  error?: { code?: string; message?: string; parameter?: string };
  [k: string]: unknown;
}

/** Atualiza o status de um item já salvo, mantendo os demais campos. */
async function updateItemStatus(
  itemId: string,
  status: string,
  lastSyncAt?: Date,
): Promise<void> {
  const repo = getRepository();
  const existing = (await repo.listPluggyItems(USER_ID)).find((i) => i.itemId === itemId);
  if (!existing) return;
  await repo.savePluggyItem({
    id: existing.id,
    userId: USER_ID,
    itemId,
    connectorName: existing.connectorName,
    status,
    lastSyncAt: lastSyncAt ?? existing.lastSyncAt,
  });
}

/** Roda o sync sem travar a resposta; erro vai só para o log. */
function syncInBackground(itemId: string, why: string): void {
  void syncItem(itemId, USER_ID).then(
    (r) => {
      console.log(
        `[pluggy-webhook] sync após ${why}: item ${itemId} — ` +
          `${r.accounts} contas, ${r.cards} cartões, ${r.transactions} transações, ` +
          `${r.installments} parcelas.`,
      );
    },
    (err) => {
      console.error(
        `[pluggy-webhook] sync após ${why} falhou (item ${itemId}):`,
        err instanceof Error ? err.message : err,
      );
    },
  );
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.PLUGGY_WEBHOOK_SECRET || '';

  if (secret) {
    const header = req.headers.get(WEBHOOK_SIGNATURE_HEADER);
    const valid = verifyWebhookSignature({
      payload: rawBody,
      header,
      secrets: [secret, process.env.PLUGGY_WEBHOOK_SECRET_OLD],
    });
    if (!valid) {
      console.warn('[pluggy-webhook] assinatura inválida — rejeitado.');
      return NextResponse.json({ error: 'Assinatura do webhook inválida.' }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === 'production') {
    // FAIL-CLOSED (P0 — auditoria 2026-12-09, achado A1): sem segredo não
    // há como verificar a assinatura; aceitar seria permitir que qualquer
    // um postasse eventos falsos (ex.: item/deleted apaga uma conexão).
    console.error(
      '[pluggy-webhook] PLUGGY_WEBHOOK_SECRET não definida em produção — recusando evento.',
    );
    return NextResponse.json(
      { error: 'Webhook não configurado.' },
      { status: 500 },
    );
  } else {
    console.warn(
      '[pluggy-webhook] PLUGGY_WEBHOOK_SECRET não definida — aceitando sem verificação (somente dev).',
    );
  }

  let event: PluggyWebhookEvent;
  try {
    event = JSON.parse(rawBody) as PluggyWebhookEvent;
  } catch {
    return NextResponse.json({ error: 'Corpo do webhook não é JSON.' }, { status: 400 });
  }

  // A notificação é para esta aplicação? (docs: use clientId para conferir)
  const expectedClientId = process.env.PLUGGY_CLIENT_ID || '';
  if (event.clientId && expectedClientId && event.clientId !== expectedClientId) {
    console.warn('[pluggy-webhook] clientId não confere — rejeitado.');
    return NextResponse.json({ error: 'clientId não confere.' }, { status: 401 });
  }

  const { event: name, eventId, itemId } = event;
  console.log('[pluggy-webhook] evento recebido:', name, 'eventId:', eventId, 'itemId:', itemId);

  if (!name) return NextResponse.json({ ok: true });

  try {
    switch (name) {
      case 'item/created': {
        if (itemId) {
          // Garante o registro mesmo se o webhook chegar antes do onSuccess
          // do widget salvar o item; o sync atualiza o lastSyncAt no fim.
          const info = await fetchItemInfo(itemId).catch(() => null);
          await getRepository().savePluggyItem({
            id: itemId,
            userId: USER_ID,
            itemId,
            connectorName: info?.connectorName,
            status: info?.status === 'LOGIN_ERROR' ? 'LOGIN_ERROR' : 'ACTIVE',
          });
          syncInBackground(itemId, 'item/created');
        }
        break;
      }
      case 'item/updated': {
        if (itemId) {
          await updateItemStatus(itemId, 'ACTIVE');
          syncInBackground(itemId, 'item/updated');
        }
        break;
      }
      case 'item/error': {
        if (itemId) {
          const code = event.error?.code ?? '';
          const info = await fetchItemInfo(itemId).catch(() => null);
          const status =
            info?.status === 'LOGIN_ERROR' || info?.status === 'OUTDATED'
              ? info.status
              : /LOGIN|CREDENTIAL|AUTH|PASSWORD|MFA/i.test(code)
                ? 'LOGIN_ERROR'
                : 'OUTDATED';
          await updateItemStatus(itemId, status);
          console.warn(
            `[pluggy-webhook] item/error: item ${itemId} → ${status} ` +
              `(código ${code || 'desconhecido'}: ${event.error?.message ?? 'sem mensagem'}).`,
          );
        }
        break;
      }
      case 'item/deleted': {
        if (itemId) {
          await getRepository().deletePluggyItem(itemId);
          console.log(`[pluggy-webhook] item/deleted: conexão ${itemId} removida.`);
        }
        break;
      }
      case 'item/login_succeeded': {
        if (itemId) await updateItemStatus(itemId, 'ACTIVE');
        break;
      }
      case 'item/waiting_user_input':
      case 'item/waiting_user_action': {
        if (itemId) {
          await updateItemStatus(itemId, name === 'item/waiting_user_input' ? 'WAITING_USER_INPUT' : 'WAITING_USER_ACTION');
          console.log(`[pluggy-webhook] ${name}: item ${itemId} aguarda ação do usuário no banco.`);
        }
        break;
      }
      case 'transactions/created':
      case 'transactions/updated':
      case 'transactions/deleted': {
        if (itemId) syncInBackground(itemId, name);
        break;
      }
      case 'connector/status_updated': {
        console.log('[pluggy-webhook] connector/status_updated:', JSON.stringify(event));
        break;
      }
      default: {
        console.log('[pluggy-webhook] evento não tratado (ignorado):', name);
        break;
      }
    }
  } catch (err) {
    // Erro no processamento local não pode virar falha de entrega: a Pluggy
    // reenviaria o evento. Registra e responde 2XX mesmo assim.
    console.error('[pluggy-webhook] erro ao processar evento', name, ':', err);
  }

  return NextResponse.json({ received: true });
}
