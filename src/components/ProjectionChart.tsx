'use client';

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBRL, monthLabel } from '@/lib/month';
import type { ProjectionMonth } from '@/lib/types';

interface ChartRow {
  month: string;
  label: string;
  Planejado: number;
  Realizado: number | null;
  Saldo: number;
  startsNegative: boolean;
}

interface TooltipProps {
  active?: boolean;
  payload?: { name?: string; value?: number | string | null; color?: string; payload?: ChartRow }[];
  label?: string;
}

function ChartTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const diff = row.Realizado === null ? null : row.Realizado - row.Planejado;
  return (
    <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--bg2)] px-3 py-2 text-[13px] shadow-lg">
      <div className="mb-1 font-mono font-semibold text-[var(--txt)]">
        {monthLabel(row.month)}
        {row.startsNegative && <span className="ml-2 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--rose)]">NEGATIVO</span>}
      </div>
      <div className="flex items-center gap-2 text-[var(--muted)]">
        <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#56b6e8]" />
        Planejado: <b className="font-mono text-[var(--txt)]">{formatBRL(row.Planejado)}</b>
      </div>
      <div className="flex items-center gap-2 text-[var(--muted)]">
        <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#7bc47f]" />
        Realizado:{' '}
        <b className="font-mono text-[var(--txt)]">{row.Realizado === null ? '— (mês futuro)' : formatBRL(row.Realizado)}</b>
      </div>
      {diff !== null && (
        <div className="flex items-center gap-2 text-[var(--muted)]">
          Diferença:{' '}
          <b className={`font-mono ${diff <= 0 ? 'text-[var(--lime)]' : 'text-[var(--rose)]'}`}>
            {diff <= 0 ? '−' : '+'}
            {formatBRL(Math.abs(diff))} {diff <= 0 ? '(abaixo do planejado)' : '(acima do planejado)'}
          </b>
        </div>
      )}
      <div className="flex items-center gap-2 text-[var(--muted)]">
        Saldo previsto:{' '}
        <b className={`font-mono ${row.Saldo < 0 ? 'text-[var(--rose)]' : 'text-[var(--txt)]'}`}>{formatBRL(row.Saldo)}</b>
      </div>
    </div>
  );
}

/**
 * Projeção de 60 meses — só o gráfico em destaque.
 * O mês de referência (mês zero) fica em âmbar, meses negativos em rosa.
 * O detalhe mês a mês foi removido: a página ficou longa e confusa com a
 * tabela de 60 linhas; o tooltip do gráfico mostra planejado, realizado,
 * diferença e saldo de cada mês.
 */
export default function ProjectionChart({
  projection,
  referenceMonth,
}: {
  projection: ProjectionMonth[];
  referenceMonth: string;
}) {
  const past = projection.filter((p) => p.month < referenceMonth);
  const future = projection.filter((p) => p.month >= referenceMonth);
  const futureNegative = future.filter((p) => p.startsNegative);
  const pastPlanned = past.reduce((a, p) => a + p.committed, 0);
  const pastActual = past.reduce((a, p) => a + (p.actual ?? 0), 0);
  const pastDiff = pastActual - pastPlanned;

  const data: ChartRow[] = projection.map((p) => ({
    month: p.month,
    label: p.label,
    Planejado: p.committed,
    Realizado: p.actual,
    Saldo: p.projectedBalance,
    startsNegative: p.startsNegative,
  }));

  return (
    <section className="panel" aria-label="Projeção de 60 meses — planejado versus realizado">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-[17px] font-bold">
          Projeção 60 meses — planejado vs. realizado
        </h2>
        <span className="font-mono text-[12.5px] text-[var(--faint)]">
          {past.length} meses de histórico · mês zero {monthLabel(referenceMonth)}
        </span>
      </div>
      <p className="mb-4 text-[14px] leading-relaxed text-[var(--muted)]">
        Nos últimos {past.length} meses você realizou{' '}
        <b className="text-[var(--txt)]">{formatBRL(pastActual)}</b> contra{' '}
        <b className="text-[var(--txt)]">{formatBRL(pastPlanned)}</b> planejados (
        <b className={pastDiff <= 0 ? 'text-[var(--lime)]' : 'text-[var(--rose)]'}>
          {pastDiff <= 0 ? '−' : '+'}
          {formatBRL(Math.abs(pastDiff))} {pastDiff <= 0 ? 'abaixo' : 'acima'}
        </b>
        ).{' '}
        {futureNegative.length > 0 ? (
          <>
            Nos próximos 5 anos, <b className="text-[var(--rose)]">{futureNegative.length} {futureNegative.length === 1 ? 'mês começa' : 'meses começam'}</b> no vermelho.
          </>
        ) : (
          <>Nenhum mês dos próximos 5 anos começa no vermelho.</>
        )}
      </p>

      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={2}>
            <CartesianGrid stroke="rgba(148,163,184,0.14)" strokeDasharray="3 5" vertical={false} />
            <XAxis
              dataKey="label"
              interval={5}
              tick={{ fill: '#8b98b0', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: '#6e7f9c', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
            <Bar dataKey="Planejado" radius={[4, 4, 0, 0]} maxBarSize={12}>
              {data.map((row) => (
                <Cell
                  key={row.month}
                  fill={
                    row.startsNegative
                      ? '#f28b9a'
                      : row.month === referenceMonth
                        ? '#f2b84b'
                        : '#56b6e8'
                  }
                />
              ))}
            </Bar>
            <Bar dataKey="Realizado" fill="#7bc47f" radius={[4, 4, 0, 0]} maxBarSize={12} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-[22px] gap-y-2 text-[13px] text-[var(--muted)]">
        <span className="inline-flex items-center gap-2">
          <i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#56b6e8]" />
          Planejado (comprometido)
        </span>
        <span className="inline-flex items-center gap-2">
          <i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#7bc47f]" />
          Realizado (só meses passados)
        </span>
        <span className="inline-flex items-center gap-2">
          <i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#f2b84b]" />
          Mês zero (selecionado)
        </span>
        <span className="inline-flex items-center gap-2">
          <i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#f28b9a]" />
          Mês que já começa negativo
        </span>
      </div>
      <p className="mt-4 border-t border-[var(--line-soft)] pt-3.5 text-[13px] text-[var(--faint)]">
        Toque em uma barra para ver planejado, realizado, diferença e saldo previsto daquele mês.
        Parcelas + recorrentes + contas fixas previstas entram no planejado.
      </p>
    </section>
  );
}
