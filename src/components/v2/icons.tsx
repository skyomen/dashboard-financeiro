/**
 * Ícones SVG inline da versão 2 — copiados da prévia
 * (dashboard-financeiro-segunda-view, v63). Nada de baixar logos ou
 * ícones em runtime: tudo aqui é vetor inline, como no plano (§3.6).
 *
 * Os tamanhos vêm do CSS (ex.: .tabbar button svg, .quick svg, .cat-ic);
 * aqui fica só o desenho, com stroke="currentColor".
 */
import type { JSX } from 'react';

type P = { className?: string; style?: React.CSSProperties };

function base(props: P, sw: number, extra?: Partial<React.SVGProps<SVGSVGElement>>) {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: props.className,
    style: props.style,
    'aria-hidden': true,
    ...extra,
  };
}

/* ── Bottom nav ── */

export function IconHome(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M4 11.5 12 4l8 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20Z" />
    </svg>
  );
}

export function IconMoves(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <circle cx="3.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconAnalysisTab(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />
    </svg>
  );
}

/* ── Topbar ── */

export function IconSearch(p: P): JSX.Element {
  return (
    <svg {...base(p, 2.2)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
  );
}

export function IconAnalysisTop(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.7)}>
      <path d="M4 19.5h16.5" />
      <path d="M5.2 15.8l4.3-3.9 3.1 2.1 5.2-5.7" />
      <path d="M15 8.2h2.9v2.9" />
      <circle cx="9.5" cy="11.9" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="12.6" cy="14" r="1.05" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCardsTop(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.9)}>
      <rect x="3" y="5.5" width="18" height="13" rx="3.5" />
      <path d="M3 10.2h18" />
      <path d="M6.5 15h4" />
    </svg>
  );
}

/* ── Quick actions ── */

export function IconAdd(p: P): JSX.Element {
  return (
    <svg {...base(p, 2.1)}>
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  );
}

export function IconParcels(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.7)}>
      <rect x="4.5" y="4.8" width="15" height="3.4" rx="1.7" />
      <rect x="4.5" y="10.3" width="11" height="3.4" rx="1.7" />
      <rect x="4.5" y="15.8" width="7" height="3.4" rx="1.7" />
    </svg>
  );
}

export function IconFlow(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.7)}>
      <path d="M4 8h13.5" />
      <path d="M14.7 5.2 17.5 8l-2.8 2.8" />
      <path d="M20 16H6.5" />
      <path d="M9.3 13.2 6.5 16l2.8 2.8" />
    </svg>
  );
}

export function IconMore(p: P): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={p.className} style={p.style} aria-hidden>
      <circle cx="5" cy="12" r="1.9" />
      <circle cx="12" cy="12" r="1.9" />
      <circle cx="19" cy="12" r="1.9" />
    </svg>
  );
}

/* ── Diversos ── */

export function IconCheck(p: P): JSX.Element {
  return (
    <svg {...base(p, 2.6)}>
      <path d="M4.5 12.5 9.8 17.5 19.5 7" />
    </svg>
  );
}

export function IconLink(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.9)}>
      <path d="M10.2 13.8a4.6 4.6 0 0 0 6.5 0l2.6-2.6a4.6 4.6 0 1 0-6.5-6.5l-1.2 1.2" />
      <path d="M13.8 10.2a4.6 4.6 0 0 0-6.5 0l-2.6 2.6a4.6 4.6 0 1 0 6.5 6.5l1.2-1.2" />
    </svg>
  );
}

export function IconChevronRight(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function IconArrowLeft(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

export function IconClose(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function IconJump(p: P): JSX.Element {
  return (
    <svg {...base(p, 2.4)}>
      <path d="M5.5 6l6 6-6 6" />
      <path d="M12 6l6 6-6 6" />
    </svg>
  );
}

/* ── Ícones de categoria (CAT_META da prévia) ──
   Categorias livres (Pluggy) que não casam com nenhuma chave conhecida
   usam IconCatGeneric com a cor que a API devolve. */

function catSvg(p: P, sw: number, children: React.ReactNode): JSX.Element {
  return (
    <svg {...base(p, sw)}>{children}</svg>
  );
}

export function IconCatMoradia(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M4.2 11.2 12 4.4l7.8 6.8" />
      <path d="M6.4 9.6v9.9h11.2V9.6" />
      <path d="M15.8 7.4V5.1h1.9v3.1" />
      <path d="M10.1 19.5v-4.7a1.9 1.9 0 0 1 3.8 0v4.7" />
      <circle cx="12" cy="10.6" r=".95" fill="currentColor" stroke="none" />
    </>
  ));
}

export function IconCatMercado(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M8.6 8.2c.7-2.3 1.8-3.5 3.4-3.5s2.7 1.2 3.4 3.5" />
      <path d="M4.3 8.2h15.4l-1.5 8.6a2.3 2.3 0 0 1-2.3 1.9H8.1a2.3 2.3 0 0 1-2.3-1.9Z" />
      <path d="M9.4 11.8v3.6M12 11.8v3.6M14.6 11.8v3.6" />
    </>
  ));
}

export function IconCatTransporte(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M5.6 16.8v-2.9l1.3-4A2.1 2.1 0 0 1 8.9 8.4h6.2a2.1 2.1 0 0 1 2 1.5l1.3 4v2.9" />
      <path d="M5.6 13.4h12.8" />
      <path d="M3.9 16.8h16.2" />
      <path d="M7.1 16.8v1.9M16.9 16.8v1.9" />
      <circle cx="8" cy="15.1" r=".95" fill="currentColor" stroke="none" />
      <circle cx="16" cy="15.1" r=".95" fill="currentColor" stroke="none" />
    </>
  ));
}

export function IconCatAssinaturas(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M6.8 9.4A6.3 6.3 0 0 1 17.5 7.3" />
      <path d="M18.1 3.6v4.1h-4.1" />
      <path d="M17.2 14.6a6.3 6.3 0 0 1-10.7 2.1" />
      <path d="M5.9 20.4v-4.1h4.1" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ));
}

export function IconCatSaude(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M12 19.4C7.3 16.2 4.5 13.3 4.5 10.2A4.4 4.4 0 0 1 12 7.1a4.4 4.4 0 0 1 7.5 3.1c0 3.1-2.8 6-7.5 9.2Z" />
      <path d="M7.2 12h2l1.1-2.1 1.9 3.8 1.1-1.7h3.5" />
    </>
  ));
}

export function IconCatLazer(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M4 7.2h16v3a2.4 2.4 0 0 0 0 4.8v3H4v-3a2.4 2.4 0 0 0 0-4.8Z" />
      <path d="M15.2 7.4v9.2" strokeDasharray="1.8 2.6" />
      <path d="M8.4 9.9v4.4l3.9-2.2Z" />
    </>
  ));
}

export function IconCatReceita(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <circle cx="12" cy="12" r="8.3" />
      <path d="M8.3 15.3l2.6-3.2 1.9 1.7 2.9-3.6" />
      <path d="M13.2 10.2h2.5v2.5" />
    </>
  ));
}

export function IconCatGeneric(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M3.5 12V4.5A1.5 1.5 0 0 1 5 3h8.5L21 10.5a2.1 2.1 0 0 1 0 3l-7.5 7.5a2.1 2.1 0 0 1-3 0Z" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
    </>
  ));
}

/** Normaliza o nome da categoria e devolve o ícone + a classe de cor da
 * prévia quando conhecida; senão, o ícone genérico (a cor vem da API). */
export function categoryIcon(name: string): { Icon: (p: P) => JSX.Element; cls: string } {
  const key = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
  switch (key) {
    case 'moradia':
      return { Icon: IconCatMoradia, cls: 'cat-moradia' };
    case 'mercado':
      return { Icon: IconCatMercado, cls: 'cat-mercado' };
    case 'transporte':
      return { Icon: IconCatTransporte, cls: 'cat-transporte' };
    case 'assinaturas':
    case 'assinatura':
      return { Icon: IconCatAssinaturas, cls: 'cat-assinaturas' };
    case 'saude':
      return { Icon: IconCatSaude, cls: 'cat-saude' };
    case 'lazer':
      return { Icon: IconCatLazer, cls: 'cat-lazer' };
    case 'receita':
      return { Icon: IconCatReceita, cls: 'cat-receita' };
    default:
      return { Icon: IconCatGeneric, cls: '' };
  }
}
