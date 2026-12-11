'use client';

/**
 * Marca Open Finance Brasil (rodada 3, entrega 3 — tarefa 7).
 *
 * Fonte: Manual de uso da marca Open Finance Brasil v.25.00.00
 * (openfinancebrasil.atlassian.net) — versão colorida azul-claro +
 * grafite, símbolo pode ser usado sozinho como ícone em ambiente
 * digital, sem gradiente/sombra/efeito. Cores oficiais da paleta do
 * manual: azul-claro #147d96, grafite #3c3c3c.
 *
 * O download oficial em SVG não abriu como texto nesta sessão, então o
 * símbolo foi desenhado fielmente a partir da marca oficial publicada:
 * o "o" é um anel grafite aberto no quadrante superior esquerdo, onde
 * três segmentos de anel azul-claro (separados por respiros) completam
 * o círculo. Nada de binário: SVG inline, geometria de arcos.
 */

const AZUL_CLARO = '#147d96';
const GRAFITE = '#3c3c3c';

/** Símbolo sozinho (função de ícone, conforme o manual). */
export function OpenFinanceSymbol({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label="Open Finance"
      style={{ display: 'block', flex: 'none' }}
    >
      {/* Anel grafite: do topo, no sentido horário, até o sudoeste. */}
      <path
        fill={GRAFITE}
        d="M24.00 4.00 A20 20 0 1 1 9.86 38.14 L16.22 31.78 A11 11 0 1 0 24.00 13.00 Z"
      />
      {/* Três segmentos azul-claro que completam o "o". */}
      <path
        fill={AZUL_CLARO}
        d="M9.37 10.36 A20 20 0 0 1 24.00 4.00 L24.00 13.00 A11 11 0 0 0 15.96 16.50 Z"
      />
      <path
        fill={AZUL_CLARO}
        d="M4.05 22.60 A20 20 0 0 1 7.42 12.82 L14.88 17.85 A11 11 0 0 0 13.03 23.23 Z"
      />
      <path
        fill={AZUL_CLARO}
        d="M7.42 35.18 A20 20 0 0 1 4.05 25.40 L13.03 24.77 A11 11 0 0 0 14.88 30.15 Z"
      />
    </svg>
  );
}

/**
 * Marca horizontal (símbolo + logotipo "openfinance" em caixa-baixa,
 * "open" em peso forte e "finance" em peso leve, como a oficial).
 * Pensada para fundo claro — o tile branco do card de conexões.
 */
export function OpenFinanceLogo({ height = 26 }: { height?: number }) {
  return (
    <span
      role="img"
      aria-label="Open Finance"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: height * 0.18,
        color: GRAFITE,
        lineHeight: 1,
        whiteSpace: 'nowrap',
      }}
    >
      <OpenFinanceSymbol size={height} />
      <span style={{ fontSize: height * 0.92, letterSpacing: '-0.03em' }}>
        <strong style={{ fontWeight: 800 }}>open</strong>
        <span style={{ fontWeight: 300 }}>finance</span>
      </span>
    </span>
  );
}
