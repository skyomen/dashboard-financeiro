'use client';

/**
 * Gráfico de linha da projeção com scrub (Fase 5 do porto v2).
 *
 * Desenha a curva de `projectedBalance` (saldo previsto do mês, da API
 * real — nunca a série falsa da prévia) e uma linha vertical
 * posicionável: tocar/arrastar sobre o gráfico move a linha até aquele
 * ponto da curva; a leitura (mês + saldo) fica por conta do componente
 * pai, que recebe o índice selecionado. Ao soltar, a linha fica no
 * último ponto tocado.
 *
 * `showAxis` liga os rótulos de mês em duas linhas (nome + ano) no
 * formato da prévia: todos os meses até 12 pontos; a cada 2 em 24; a
 * cada 6 em 60, mais o mês final. O ponto mais baixo da fatia é
 * marcado em âmbar; a linha do zero aparece quando a curva cruza
 * valores negativos.
 */
import { useCallback, useRef } from 'react';
import type { ProjectionMonth } from '@/lib/types';
import { monthAbbr } from '@/lib/v2/analysis';

interface ProjScrubChartProps {
  /** Fatia da projeção a desenhar (já no horizonte escolhido). */
  points: ProjectionMonth[];
  /** Índice do ponto selecionado (linha vertical). */
  selected: number;
  onSelect: (index: number) => void;
  /** Rótulos de mês no eixo (Fluxo de Caixa); o deck usa sem eixo. */
  showAxis?: boolean;
  /** Cor da linha da curva. */
  stroke?: string;
}

const W = 340;
const X0 = 10;
const X1 = 330;

export default function ProjScrubChart({ points, selected, onSelect, showAxis, stroke = '#6ea8ff' }: ProjScrubChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const scrubbing = useRef(false);

  const n = points.length;
  const values = points.map((p) => p.projectedBalance);
  const mnRaw = n > 0 ? Math.min(...values, 0) : 0;
  const mxRaw = n > 0 ? Math.max(...values, 0) : 0;
  const pad = Math.max(50, (mxRaw - mnRaw) * 0.12);
  const mn = mnRaw - pad;
  const mx = mxRaw + pad;

  /* Área do gráfico: com eixo, o viewBox ganha 24px embaixo para os
     rótulos de duas linhas (como na prévia: 0 0 340 184). */
  const top = 12;
  const base = showAxis ? 160 : 158;
  const vbH = showAxis ? 184 : 170;

  const x = useCallback(
    (i: number) => (n <= 1 ? X0 : X0 + (i * (X1 - X0)) / (n - 1)),
    [n],
  );
  const y = useCallback(
    (v: number) => base - ((v - mn) / (mx - mn || 1)) * (base - top),
    [base, mn, mx],
  );

  const path =
    n === 0
      ? ''
      : points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.projectedBalance).toFixed(1)}`).join(' ');

  const minI = n === 0 ? -1 : values.indexOf(Math.min(...values));
  const zeroY = mn < 0 && mx > 0 ? y(0) : null;

  const scrubTo = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || n === 0) return;
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const sx = ((clientX - r.left) / r.width) * W;
      const idx = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((sx - X0) / (X1 - X0)) * (n - 1))));
      onSelect(idx);
    },
    [n, onSelect],
  );

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    scrubbing.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubTo(e.clientX);
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (scrubbing.current) scrubTo(e.clientX);
  }
  function endScrub() {
    scrubbing.current = false;
  }

  /* Rótulos do eixo em duas linhas (mês em cima, ano embaixo). */
  let axis = null;
  if (showAxis && n > 0) {
    const step = n <= 12 ? 1 : n <= 30 ? 2 : 6;
    const lbls: React.ReactNode[] = [];
    let lastLbl = -1;
    for (let i = 0; i < n; i++) {
      let show = i % step === 0;
      if (!show && i === n - 1 && i - lastLbl >= Math.ceil(step * 0.6)) show = true;
      if (!show) continue;
      lastLbl = i;
      const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      const ax = i === 0 ? 8 : i === n - 1 ? 332 : x(i);
      const [mon, yr] = [monthAbbr(points[i].month).split('/')[0], points[i].month.slice(0, 4)];
      lbls.push(
        <g key={i}>
          {step > 1 && (
            <line x1={x(i)} x2={x(i)} y1={base} y2={base + 3.5} stroke="rgba(255,255,255,.35)" strokeWidth={1} />
          )}
          <text x={ax} y={base + 14} textAnchor={anchor} fill="rgba(255,255,255,.55)" fontSize={9}>
            {mon}
          </text>
          <text x={ax} y={base + 26} textAnchor={anchor} fill="rgba(255,255,255,.38)" fontSize={8}>
            {yr}
          </text>
        </g>,
      );
    }
    axis = <>{lbls}</>;
  }

  const sel = Math.max(0, Math.min(n - 1, selected));
  const selVal = n > 0 ? points[sel].projectedBalance : 0;

  return (
    <div
      className="sl-proj-wrap"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
      role="img"
      aria-label="Gráfico da projeção de saldo — toque e arraste para posicionar a linha e ver o mês e o valor projetado"
    >
      <svg ref={svgRef} viewBox={`0 0 ${W} ${vbH}`} style={{ width: '100%' }}>
        <defs>
          <linearGradient id="proj-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={stroke} stopOpacity=".34" />
            <stop offset="1" stopColor={stroke} stopOpacity=".02" />
          </linearGradient>
        </defs>
        {n > 0 && (
          <>
            <path d={`${path} L${x(n - 1).toFixed(1)} ${base} L${X0} ${base} Z`} fill="url(#proj-fill)" />
            {zeroY !== null && (
              <>
                <line x1={X0} x2={X1} y1={zeroY} y2={zeroY} stroke="rgba(255,255,255,.25)" strokeDasharray="4 4" />
                <text x={X1} y={zeroY} dy={-4} textAnchor="end" fill="rgba(255,255,255,.55)" fontSize={9.5}>
                  zero
                </text>
              </>
            )}
            <path d={path} fill="none" stroke={stroke} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            {minI >= 0 && (
              <circle cx={x(minI)} cy={y(points[minI].projectedBalance)} r={4.5} fill="#f2b84b" />
            )}
            <text x={X0} y={12} fill="rgba(255,255,255,.55)" fontSize={9.5}>
              R$ {Math.round(mx / 1000)} mil
            </text>
            {axis}
            <g aria-hidden="true">
              <line x1={x(sel)} x2={x(sel)} y1={top - 2} y2={base} stroke="rgba(255,255,255,.85)" strokeWidth={1.6} />
              <circle cx={x(sel)} cy={y(selVal)} r={9.5} fill="rgba(255,255,255,.20)" />
              <circle cx={x(sel)} cy={y(selVal)} r={5} fill="#fff" stroke={selVal < 0 ? '#ff6b5e' : stroke} strokeWidth={2.5} />
            </g>
          </>
        )}
      </svg>
    </div>
  );
}
