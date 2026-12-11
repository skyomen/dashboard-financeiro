/**
 * Autenticação da rota de cron (§8.18).
 *
 * A Vercel Cron chama a rota com `Authorization: Bearer <CRON_SECRET>`
 * quando a variável CRON_SECRET existe no projeto. A decisão é pura
 * (testável sem rede/banco) e falha fechado:
 *   - sem segredo configurado no servidor → 'missing-secret' (a rota
 *     responde 500 e NÃO sincroniza — nunca um cron aberto);
 *   - header ausente ou diferente → 'unauthorized' (401);
 *   - header exato → 'ok'.
 * A comparação é em tempo constante para não vazar o segredo por
 * timing. O valor do segredo nunca vai para o código nem para o git:
 * ele vive só nas variáveis de ambiente da Vercel.
 */

import { timingSafeEqual } from 'node:crypto';

export type CronAuthDecision = 'ok' | 'missing-secret' | 'unauthorized';

export function cronAuthDecision(
  authorizationHeader: string | null | undefined,
  secret: string | null | undefined,
): CronAuthDecision {
  const expected = (secret ?? '').trim();
  if (!expected) return 'missing-secret';
  const header = (authorizationHeader ?? '').trim();
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return 'unauthorized';
  const provided = header.slice(prefix.length).trim();
  if (!provided) return 'unauthorized';
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return 'unauthorized';
  return timingSafeEqual(a, b) ? 'ok' : 'unauthorized';
}
