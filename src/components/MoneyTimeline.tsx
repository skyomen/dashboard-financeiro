'use client';

import { formatBRL, monthLabel } from '@/lib/month';
import type { MonthSummary } from '@/lib/types';

/**
 * Linha do tempo do dinheiro — a sequência do mês, na ordem em que o
 * dinheiro se move: a receita chega no dia do recebimento e depois vêm os
 * vencimentos, um a um, com o saldo acumulado depois de cada um. Vencimentos
 * próximos ficam no mesmo período de pagamento.
 */
export default function MoneyTimeline({ summary }: { summary: MonthSummary }) {
  const monthName = monthLabel(summary.month).split(' de ')[0].toLowerCase();
  return (
    <section className="panel mb-4" aria-label="Linha do tempo do mês">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Linha do tempo do mês</h2>
        <span className="font-mono text-[12.5px] text-[var(--faint)]">
          receita dia {summary.incomeDay} · depois os vencimentos
        </span>
      </div>
      <p className="mb-4 text-[14px] leading-relaxed text-[var(--muted)]">
        A receita de {formatBRL(summary.revenue)} chega no dia {summary.incomeDay} e paga os
        vencimentos de {monthName}, em ordem. O saldo ao lado de cada linha é o que sobra depois
        dela.
      </p>

      {/* Cobertura */}
      <div
        className={`mb-4 rounded-xl border px-4 py-3 text-[14px] leading-relaxed ${
          summary.timelineCovers
            ? 'border-[rgba(123,196,127,0.35)] bg-[rgba(123,196,127,0.08)] text-[var(--lime)]'
            : 'border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] text-[var(--rose)]'
        }`}
        role="note"
      >
        {summary.timelineCovers ? (
          <>
            <b>A receita cobre todos os vencimentos do mês.</b> Depois de pagar tudo, sobram{' '}
            <b className="font-mono">{formatBRL(summary.projectedBalance)}</b>.
          </>
        ) : (
          <>
            <b>A receita não cobre os vencimentos do mês.</b> Faltam{' '}
            <b className="font-mono">{formatBRL(summary.timelineShortfall)}</b> para pagar tudo
            que vence em {monthName}.
          </>
        )}
      </div>

      {/* Períodos de pagamento */}
      {summary.paymentPeriods.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Períodos de pagamento">
          {summary.paymentPeriods.map((p) => (
            <span
              key={p.id}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium ${
                p.covered
                  ? 'border-[var(--line)] bg-[var(--panel2)] text-[var(--muted)]'
                  : 'border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] text-[var(--rose)]'
              }`}
              title={`Saldo depois do período: ${formatBRL(p.balanceAfter)}`}
            >
              <span className="font-semibold text-[var(--txt)]">{p.label}</span>
              {formatBRL(p.totalDue)} a pagar
            </span>
          ))}
        </div>
      )}

      {/* Eventos em ordem */}
      <ol className="m-0 list-none p-0">
        {summary.timeline.map((e, i) => (
          <li key={e.id} className="relative flex gap-3.5 pb-4 pl-1 last:pb-0.5">
            {/* Linha vertical */}
            {i < summary.timeline.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-[17px] top-9 w-px bg-[var(--line)]"
              />
            )}
            <span
              aria-hidden="true"
              className={`z-[1] flex h-[27px] w-[27px] flex-none items-center justify-center rounded-full border font-mono text-[11px] font-bold ${
                e.kind === 'income'
                  ? 'border-[rgba(123,196,127,0.5)] bg-[rgba(123,196,127,0.14)] text-[var(--lime)]'
                  : e.balanceAfter < 0
                    ? 'border-[rgba(242,139,154,0.5)] bg-[rgba(242,139,154,0.14)] text-[var(--rose)]'
                    : 'border-[var(--line)] bg-[var(--panel2)] text-[var(--muted)]'
              }`}
            >
              {e.kind === 'income' ? '+' : '−'}
            </span>
            <div className="min-w-0 flex-1 border-b border-[var(--line-soft)] pb-3.5 last:border-b-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[14.5px] font-semibold">
                    <span className="mr-2 font-mono text-[12px] text-[var(--faint)]">
                      dia {e.day}
                    </span>
                    {e.label}
                  </span>
                  {e.detail && (
                    <div className="mt-px text-[12.5px] text-[var(--faint)]">{e.detail}</div>
                  )}
                </div>
                <div className="text-right">
                  <div
                    className={`font-mono text-[15px] font-bold ${
                      e.amount > 0 ? 'text-[var(--lime)]' : 'text-[var(--txt)]'
                    }`}
                  >
                    {e.amount > 0 ? '+' : '−'}
                    {formatBRL(Math.abs(e.amount))}
                  </div>
                  <div
                    className={`mt-px font-mono text-[12px] ${
                      e.balanceAfter < 0 ? 'text-[var(--rose)]' : 'text-[var(--faint)]'
                    }`}
                  >
                    saldo {formatBRL(e.balanceAfter)}
                  </div>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
