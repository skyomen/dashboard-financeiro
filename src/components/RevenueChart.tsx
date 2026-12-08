'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBRL } from '@/lib/month';
import type { HistoryPoint } from '@/lib/types';

interface TooltipProps {
  active?: boolean;
  payload?: { name?: string; value?: number | string; color?: string }[];
  label?: string;
}

function ChartTooltip({ active, payload, label }: TooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--bg2)] px-3 py-2 text-[13px] shadow-lg">
      <div className="mb-1 font-mono font-semibold text-[var(--txt)]">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-[var(--muted)]">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />
          {p.name}: <b className="font-mono text-[var(--txt)]">{formatBRL(Number(p.value))}</b>
        </div>
      ))}
    </div>
  );
}

export default function RevenueChart({ history }: { history: HistoryPoint[] }) {
  const data = history.map((h) => ({ label: h.label, Receita: h.revenue, Despesa: h.expense }));
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={4}>
          <CartesianGrid stroke="rgba(148,197,255,0.12)" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: '#93a5bb', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fill: '#5f7189', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
          />
          <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(148,197,255,0.06)' }} />
          <Bar dataKey="Receita" fill="#2dd4ee" radius={[5, 5, 0, 0]} maxBarSize={26} />
          <Bar dataKey="Despesa" fill="#fb923c" radius={[5, 5, 0, 0]} maxBarSize={26} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
