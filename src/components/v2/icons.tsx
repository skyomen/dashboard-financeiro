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

export function IconCatAlimentacao(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M7 3.5v7M4.8 3.5v4.2a2.2 2.2 0 0 0 4.4 0V3.5" />
      <path d="M7 10.5v10" />
      <path d="M17.5 3.5c-1.6 1.8-2.4 4.4-2.4 7 0 1.9.8 3 2.4 3v7" />
      <path d="M17.5 3.5v17" />
    </>
  ));
}

export function IconCatEducacao(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M12 6.2C10.3 4.7 7.6 4.1 4.5 4.4v13.7c3.1-.3 5.8.3 7.5 1.8 1.7-1.5 4.4-2.1 7.5-1.8V4.4c-3.1-.3-5.8.3-7.5 1.8Z" />
      <path d="M12 6.2v13.7" />
    </>
  ));
}

export function IconCatCompras(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M5.2 8h13.6l-1.1 11a2 2 0 0 1-2 1.8H8.3a2 2 0 0 1-2-1.8Z" />
      <path d="M8.8 10.5V6.6a3.2 3.2 0 0 1 6.4 0v3.9" />
    </>
  ));
}

export function IconCatViagem(p: P): JSX.Element {
  return catSvg(p, 1.7, (
    <>
      <path d="M10.6 13.4 3.8 11l1.7-1.7 5 .9L15 4.6a2 2 0 0 1 3.2 2.3l-4.4 5.4.8 5-1.7 1.7-2.3-5.6Z" />
      <path d="m10.6 13.4-2 4.2" />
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
/* ── Perfil / Configurações (Fase 6) ──
   Ícones sólidos brancos da prévia (#ov-profile, #ov-security,
   #ov-settings): preenchidos, como no print de referência. */

function fillBase(props: P) {
  return {
    viewBox: '0 0 24 24',
    fill: 'currentColor',
    stroke: 'none',
    className: props.className,
    style: props.style,
    'aria-hidden': true,
  };
}

export function IconPerson(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M12 12c2.2 0 4-1.8 4-4s-1.8-4-4-4-4 1.8-4 4 1.8 4 4 4zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z" />
    </svg>
  );
}

export function IconShieldCheck(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M12 1.8 3.5 5.2v6.1c0 5.3 3.6 10.2 8.5 11.9 4.9-1.7 8.5-6.6 8.5-11.9V5.2L12 1.8zm-1.6 14.6-3-3 1.4-1.4 1.6 1.6 4.2-4.2 1.4 1.4-5.6 5.6z" />
    </svg>
  );
}

export function IconHelp(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z" />
    </svg>
  );
}

export function IconGear(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59-.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
    </svg>
  );
}

export function IconLogout(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5-5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z" />
    </svg>
  );
}

export function IconLock(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9zm3 3.2c1 0 1.8.8 1.8 1.8 0 .7-.4 1.3-1 1.6V18h-1.6v-1.4c-.6-.3-1-1-1-1.6 0-1 .8-1.8 1.8-1.8z" />
    </svg>
  );
}

export function IconDiamond(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M19 3H5L2 9l10 12L22 9l-3-6zM9.62 8l1.5-3h1.76l1.5 3H9.62zM11 10v6.68L5.44 10H11zm2 0h5.56L13 16.68V10zm6.26-2h-3.65l-1.5-3h3.65l1.5 3zM6.24 5h3.65l-1.5 3H4.74l1.5-3z" />
    </svg>
  );
}

export function IconCamera(p: P): JSX.Element {
  return (
    <svg {...base(p, 2)}>
      <path d="M4 8h2.2l1.7-2.4A1.6 1.6 0 0 1 9.2 4.8h5.6c.5 0 1 .3 1.3.8L17.8 8H20a1.6 1.6 0 0 1 1.6 1.6V18a1.6 1.6 0 0 1-1.6 1.6H4A1.6 1.6 0 0 1 2.4 18V9.6A1.6 1.6 0 0 1 4 8Z" />
      <circle cx="12" cy="13" r="3.4" />
    </svg>
  );
}

export function IconBell(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M12 22c1.3 0 2.4-1.1 2.4-2.4H9.6C9.6 20.9 10.7 22 12 22zm7-5.3v.8H5v-.8l1.8-1.8v-4.7C6.8 6.7 9 4.3 12 4.1V3.6c0-.8.7-1.6 1.6-1.6s1.6.7 1.6 1.6v.5c3 .3 5.1 2.6 5.1 6.1v4.7l1.7 1.8z" />
    </svg>
  );
}

export function IconEyeOff(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path
        fillRule="evenodd"
        d="M12 4.5C7 4.5 2.7 7.6 1 12c1.7 4.4 6 7.5 11 7.5s9.3-3.1 11-7.5c-1.7-4.4-6-7.5-11-7.5zm0 12.5a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8.2a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z"
      />
    </svg>
  );
}

export function IconBolt(p: P): JSX.Element {
  return (
    <svg {...fillBase(p)}>
      <path d="M13.5 2 4.5 13.5h5.7L9 22l9-11.5h-5.7l1.2-8.5z" />
    </svg>
  );
}

export function categoryIcon(name: string): { Icon: (p: P) => JSX.Element; cls: string } {
  const key = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
  switch (key) {
    case 'moradia':
    case 'casa':
      return { Icon: IconCatMoradia, cls: 'cat-moradia' };
    case 'mercado':
      return { Icon: IconCatMercado, cls: 'cat-mercado' };
    case 'alimentacao':
      return { Icon: IconCatAlimentacao, cls: 'cat-alimentacao' };
    case 'educacao':
      return { Icon: IconCatEducacao, cls: 'cat-educacao' };
    case 'compras':
      return { Icon: IconCatCompras, cls: 'cat-compras' };
    case 'viagem':
      return { Icon: IconCatViagem, cls: 'cat-viagem' };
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

/* ── Segurança (rodada 3, entrega 4): aparelhos + excluir conta ── */

export function IconPhone(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.9)}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" />
    </svg>
  );
}

export function IconTablet(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.9)}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M11 17.8h2" />
    </svg>
  );
}

export function IconComputer(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.9)}>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M12 16.5v4M8.5 20.5h7" />
    </svg>
  );
}

/** Coração quebrado — "Excluir conta" na tela Segurança. */
export function IconBrokenHeart(p: P): JSX.Element {
  return (
    <svg {...base(p, 1.9)}>
      <path d="M12 20.5C7 16.5 3.5 13.2 3.5 9.3 3.5 6.4 5.7 4.5 8.2 4.5c1.5 0 3 .8 3.8 2 .8-1.2 2.3-2 3.8-2 2.5 0 4.7 1.9 4.7 4.8 0 3.9-3.5 7.2-8.5 11.2Z" />
      <path d="m12.2 6.8-1.4 2.4 2.3 1.9-1.9 2.5 1.2 2.2" />
    </svg>
  );
}
