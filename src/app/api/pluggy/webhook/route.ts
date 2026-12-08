import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

/**
 * POST /api/pluggy/webhook — recebe eventos da Pluggy (ex.: item atualizado,
 * transação nova) para re-sincronizar os dados.
 *
 * TODO (próxima IA — NÃO está pronto):
 *   1. Confirmar na documentação atual da Pluggy qual header traz a
 *      assinatura (aqui assumimos `x-pluggy-signature`, HMAC-SHA256 do corpo
 *      cru com PLUGGY_WEBHOOK_SECRET). Se o header for outro, ajuste
 *      SIGNATURE_HEADER abaixo.
 *   2. Quando o evento chegar, buscar as transações novas do itemId e
 *      gravar no banco via FinanceRepository.upsertTransactions.
 *   3. Atualizar PluggyItem.lastSyncAt.
 *
 * Comportamento atual: se PLUGGY_WEBHOOK_SECRET estiver definido, exige
 * assinatura válida; se não estiver, aceita e registra um aviso no log
 * (modo desenvolvimento — nunca deixe assim em produção).
 */
const SIGNATURE_HEADER = 'x-pluggy-signature';

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.PLUGGY_WEBHOOK_SECRET || '';

  if (secret) {
    const signature = req.headers.get(SIGNATURE_HEADER) || '';
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return NextResponse.json({ error: 'Assinatura do webhook inválida.' }, { status: 401 });
    }
  } else {
    console.warn('[pluggy-webhook] PLUGGY_WEBHOOK_SECRET não definida — aceitando sem verificação (somente dev).');
  }

  const event = JSON.parse(rawBody) as { event?: string; itemId?: string; [k: string]: unknown };
  // TODO: processar o evento (ver cabeçalho do arquivo).
  console.log('[pluggy-webhook] evento recebido:', event.event, 'itemId:', event.itemId);

  return NextResponse.json({ ok: true });
}
