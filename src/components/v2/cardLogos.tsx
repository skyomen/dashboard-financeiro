/**
 * Logos de banco e de bandeira dos cartões (TAREFA 6 · F6).
 *
 * Os PNGs oficiais vivem embutidos como base64 em `./cardLogosData`
 * (extraídos da prévia de referência: `BANK_LOGOS` e `BRAND_LOGOS`) —
 * o push por snapshot só aceita arquivos UTF-8, então os PNGs não
 * podem ir como arquivos binários em `public/`. Só os 6 usados pelo
 * app (nubank, btg, xp, itau, visa, mastercard); Amex (219KB) e os
 * demais bancos da prévia não são usados e ficaram de fora.
 *
 * Mapeamento:
 * - banco: `Card.gradient` É a chave do banco (nubank/btg/xp/itau);
 *   `gradient: 'default'` (cartão manual de banco desconhecido) não
 *   tem logo — vazio honesto, em vez de inventar um banco.
 * - bandeira: `variant` com "visa" → Visa; qualquer outra variant
 *   preenchida → Mastercard (regra da prévia: `brandMark()` usa
 *   Mastercard como padrão); variant vazia → sem logo.
 *
 * Os filtros de contraste por banco (nubank/inter branco, xp invertido)
 * já existem em home.css (`.mc-logo[data-bank=...] img`) — o JSX só
 * precisa passar `data-bank`.
 */
import type { Card } from '@/lib/types';
import { CARD_LOGOS } from './cardLogosData';

/** Data URI do logo do banco, ou null quando o banco é desconhecido. */
export function bankLogoSrc(gradient: Card['gradient']): string | null {
  switch (gradient) {
    case 'nubank':
      return CARD_LOGOS.nubank;
    case 'btg':
      return CARD_LOGOS.btg;
    case 'xp':
      return CARD_LOGOS.xp;
    case 'itau':
      return CARD_LOGOS.itau;
    default:
      return null;
  }
}

/** Logo da bandeira a partir da variant, ou null sem variant. */
export function brandLogo(variant: string): { src: string; alt: string; cls: string } | null {
  if (!variant.trim()) return null;
  if (/visa/i.test(variant)) return { src: CARD_LOGOS.visa, alt: 'Visa', cls: 'sm b-visa' };
  return { src: CARD_LOGOS.mastercard, alt: 'Mastercard', cls: '' };
}
