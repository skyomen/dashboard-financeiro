'use client';

/**
 * Logos de banco e de bandeira + apresentação do cartão (tarefas 5–6).
 *
 * Banco: identificado em src/lib/banks.ts (código → instituição →
 * nome do cartão). Com PNG oficial já embutido no app (nubank, btg,
 * xp, itau — cardLogosData.ts), usa a imagem com filtro de contraste
 * sobre a cor do cartão. Sem asset, usa wordmark/monograma desenhado
 * com a cor da marca — nunca hotlink externo (egress/CSP) nem logo de
 * outro banco. Desconhecido: iniciais do nome sobre a skin padrão.
 *
 * Bandeira: só quando a variant nomeia a bandeira (Mastercard/Visa/
 * Elo/Amex). Antes, qualquer variant virava Mastercard — com variant
 * "CREDIT_CARD" isso era logo errado; agora sem bandeira conhecida
 * não há logo (a UI mostra o texto da variant).
 */
import type { AccountSummary, Card } from '@/lib/types';
import {
  bankByKey,
  bankGradientCss,
  connectedAccountDisplayName,
  connectedCardDisplayName,
  identifyBank,
  isNubankUltraviolet,
  LEGACY_GRADIENT_CSS,
  type BankIdentity,
} from '@/lib/banks';
import { CARD_LOGOS } from './cardLogosData';

/** Data URI do logo oficial do banco, ou null sem asset no app. */
export function bankLogoSrc(bankKey: string | undefined | null): string | null {
  const bank = bankByKey(bankKey);
  if (!bank?.hasLogoAsset) return null;
  return CARD_LOGOS[bank.key] ?? null;
}

export interface BrandLogo {
  src: string;
  alt: string;
  cls: string;
}

/** Logo da bandeira a partir da variant, ou null sem bandeira conhecida. */
export function brandLogo(variant: string): BrandLogo | null {
  const v = variant.toLowerCase();
  if (/visa/.test(v)) return { src: CARD_LOGOS.visa, alt: 'Visa', cls: 'sm b-visa' };
  if (/master/.test(v)) return { src: CARD_LOGOS.mastercard, alt: 'Mastercard', cls: '' };
  return null;
}

/** Rótulo curto da bandeira/nível para texto (Elo, Amex, Black...). */
export function brandLabel(variant: string): string {
  const v = variant.trim();
  if (!v || /credit.?card/i.test(v)) return '';
  return v;
}

export interface CardPresentation {
  bank: BankIdentity | null;
  ultraviolet: boolean;
  /** Nome para exibir (ex.: "Nubank Ultravioleta"). */
  displayName: string;
  /** Variant para exibir (ex.: "Mastercard Black"), pode ser ''. */
  variantLabel: string;
  /** background CSS da skin (mini e cartão grande, o mesmo). */
  background: string;
  connected: boolean;
}

/**
 * Resolve a apresentação de um cartão. Conectado: banco identificado
 * manda na cor/logo/nome (mesmo cartão sincronizado antes da rodada
 * 3.7, com gradient 'default' e name 'ultraviolet-black', já aparece
 * certo). Manual: cor escolhida pelo usuário é respeitada e o nome é
 * o que ele cadastrou — identificação não sobrescreve escolha manual.
 */
export function cardPresentation(
  card: Card,
  account?: AccountSummary | null,
): CardPresentation {
  const connected = Boolean(card.connected || account?.pluggyId);
  if (!connected) {
    return {
      bank: bankByKey(card.gradient),
      ultraviolet: false,
      displayName: card.name,
      variantLabel: brandLabel(card.variant),
      background: LEGACY_GRADIENT_CSS[card.gradient] ?? LEGACY_GRADIENT_CSS.default,
      connected: false,
    };
  }
  const bank =
    bankByKey(card.bankKey) ??
    bankByKey(account?.bankKey) ??
    identifyBank({
      bankCode: account?.bankCode,
      institutionName: account?.name,
      cardName: card.name,
    }) ??
    bankByKey(card.gradient);
  // Skin derivada na leitura: o cartão já conectado (gradient gravado
  // 'nubank-ultraviolet' ou nome Ultravioleta/Black) ganha o roxo
  // escuro degradê atual sem precisar reconectar nem re-sincronizar.
  const ultraviolet =
    bank?.key === 'nubank' &&
    (card.gradient === 'nubank-ultraviolet' || isNubankUltraviolet(bank, card.name, card.variant));
  return {
    bank,
    ultraviolet,
    displayName: connectedCardDisplayName(card.name, bank, card.variant),
    variantLabel: brandLabel(card.variant),
    background: bankGradientCss(bank, ultraviolet),
    connected: true,
  };
}

/** Nome de exibição de uma conta (conectada: nome curto do banco). */
export function accountDisplayName(account: AccountSummary): string {
  if (account.manual) return account.name;
  const bank =
    bankByKey(account.bankKey) ??
    identifyBank({ bankCode: account.bankCode, institutionName: account.name });
  return connectedAccountDisplayName(account.name, bank);
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase();
}

/**
 * Marca do banco sobre a skin do cartão: PNG oficial com contraste,
 * wordmark da marca, ou iniciais (desconhecido). `size` = 'mini'
 * (lista/Home) ou 'big' (detalhe).
 */
export function BankMark({
  presentation,
  size = 'mini',
}: {
  presentation: CardPresentation;
  size?: 'mini' | 'big';
}) {
  const { bank, displayName } = presentation;
  const src = bankLogoSrc(bank?.key);
  if (bank && src) {
    return (
      <span className="mc-logo" data-bank={bank.key}>
        <img
          src={src}
          alt={bank.name}
          style={bank.logoFilter ? { filter: bank.logoFilter } : undefined}
        />
      </span>
    );
  }
  if (bank) {
    // Wordmark desenhado: texto da marca em branco sobre a cor do
    // banco (contraste garantido pelo gradiente escuro/colorido).
    return (
      <span
        className={`mc-logo mc-wordmark${size === 'big' ? ' big' : ''}`}
        data-bank={bank.key}
        aria-label={bank.name}
        style={bank.wordmarkColor ? { color: bank.wordmarkColor } : undefined}
      >
        {bank.wordmark}
      </span>
    );
  }
  return (
    <span className={`mc-logo mc-wordmark${size === 'big' ? ' big' : ''}`} aria-label={displayName}>
      {initials(displayName)}
    </span>
  );
}
