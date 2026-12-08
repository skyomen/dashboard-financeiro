'use client';

import { useCallback, useEffect, useState } from 'react';
import { currentMonthKey, formatBRL, formatBRLShort, monthLabel } from '@/lib/month';
import type { DashboardData } from '@/lib/types';
import ThemeToggle from '@/components/ThemeToggle';
import MonthSelector from '@/components/MonthSelector';
import RevenueChart from '@/components/RevenueChart';
import PluggyPanel from '@/components/PluggyPanel';
import BottomNav from '@/components/BottomNav';

function cardById(cards: DashboardData['cards'], id: string) {
  return cards.find((c) => c.id === id);
}

export default function Dashboard() {
  const [month, setMonth] = useState<string>(currentMonthKey());
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (m: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard?month=${m}&projectionMonths=12`);
      const json = (await res.json()) as DashboardData & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Falha ao carregar o dashboard.');
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar o dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [month, load]);

  const summary = data?.summary;
  const negativeMonths = data?.projection.filter((p) => p.startsNegative) ?? [];

  return (
    <div className="relative z-[1] mx-auto max-w-[1240px] px-4 pb-28 pt-5 sm:px-5 sm:pt-7 md:pb-14">
      {/* ── Cabeçalho ── */}
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(26px,4.5vw,38px)] font-extrabold leading-[1.05] tracking-[-0.02em]">
            Visão geral <span className="text-[var(--cyan)]">· {summary ? monthLabel(month).split(' de ')[0] : ''}</span>
          </h1>
          <p className="mt-2 max-w-[52ch] text-[15px] text-[var(--muted)]">
            Receitas, faturas, parcelas e contas fixas do mês — e o quanto dos próximos meses já está
            comprometido.
          </p>
          <span className="mt-3 inline-flex items-center gap-2 rounded-full border border-[rgba(251,191,36,0.35)] bg-[rgba(251,191,36,0.08)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--amber)]">
            <span className="h-[7px] w-[7px] rounded-full bg-[var(--amber)] shadow-[0_0_10px_var(--amber)]" />
            Modelo visual · dados fictícios
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <MonthSelector month={month} onChange={setMonth} />
          <ThemeToggle />
        </div>
      </header>

      {error && (
        <div className="mb-5 rounded-2xl border border-[rgba(251,113,133,0.4)] bg-[rgba(251,113,133,0.08)] px-5 py-4 text-[14.5px] text-[var(--rose)]" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <p className="py-16 text-center text-[var(--muted)]">Carregando o mês…</p>
      ) : (
        summary &&
        data && (
          <div className="fade">
            {/* ── KPIs ── */}
            <section id="visao-geral" className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4" aria-label="Resumo do mês">
              <article className="panel px-4 py-5 sm:px-[22px]">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
                  <span className="h-2 w-2 rounded-[2px] bg-[var(--cyan)]" /> Receita do mês
                </div>
                <div className="mt-3 font-mono text-[clamp(19px,2.6vw,31px)] font-bold tracking-[-0.02em]">{formatBRL(summary.revenue)}</div>
                <div className="mt-1.5 text-[13.5px] text-[var(--muted)]">
                  <span className={`rounded-md px-2 py-[3px] font-mono text-[12px] ${summary.revenueDeltaUp ? 'bg-[rgba(163,230,53,0.1)] text-[var(--lime)]' : 'bg-[rgba(251,113,133,0.1)] text-[var(--rose)]'}`}>
                    {summary.revenueDelta}
                  </span>
                </div>
              </article>
              <article className="panel px-4 py-5 sm:px-[22px]">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
                  <span className="h-2 w-2 rounded-[2px] bg-[var(--orange)]" /> Total a pagar
                </div>
                <div className="mt-3 font-mono text-[clamp(19px,2.6vw,31px)] font-bold tracking-[-0.02em]">{formatBRL(summary.totalToPay)}</div>
                <div className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--muted)]">
                  Cartões <b className="text-[var(--txt)]">{formatBRL(summary.totalCards)}</b> + fixas{' '}
                  <b className="text-[var(--txt)]">{formatBRL(summary.totalFixed)}</b>
                </div>
              </article>
              <article className="panel kpi-hero px-4 py-5 sm:px-[22px]">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
                  <span className="h-2 w-2 rounded-[2px] bg-[var(--cyan)]" /> Saldo previsto
                </div>
                <div className="kpi-value mt-3 font-mono text-[clamp(19px,2.6vw,31px)] font-bold tracking-[-0.02em]">{formatBRL(summary.projectedBalance)}</div>
                <div className="mt-1.5 text-[13.5px] text-[var(--muted)]">
                  Sobra de <b className="text-[var(--txt)]">{summary.balancePct}%</b> da receita depois de tudo pago
                </div>
              </article>
              <article className="panel px-4 py-5 sm:px-[22px]">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
                  <span className="h-2 w-2 rounded-[2px] bg-[#f472b6]" /> Parcelas em aberto
                </div>
                <div className="mt-3 font-mono text-[clamp(19px,2.6vw,31px)] font-bold tracking-[-0.02em]">{formatBRL(summary.installmentsOpenTotal)}</div>
                <div className="mt-1.5 text-[13.5px] text-[var(--muted)]">
                  Restantes em <b className="text-[var(--txt)]">{summary.installmentsCount} compras</b> · {formatBRL(summary.installmentsMonthly)}/mês
                </div>
              </article>
            </section>

            {/* ── Alerta de mês negativo ── */}
            {negativeMonths.length > 0 && (
              <div className="mb-5 flex items-start gap-3.5 rounded-2xl border border-[rgba(251,191,36,0.4)] bg-[linear-gradient(90deg,rgba(251,191,36,0.12),rgba(251,191,36,0.03))] px-5 py-4" role="note">
                <span aria-hidden="true" className="mt-0.5 flex-none text-[var(--amber)]">⚠</span>
                <p className="m-0 text-[14.5px] leading-relaxed text-[var(--amber)]">
                  <b>{monthLabel(negativeMonths[0].month)} já começa no vermelho:</b> as despesas já
                  comprometidas somam <b>{formatBRL(negativeMonths[0].committed)}</b> contra uma receita
                  estimada de <b>{formatBRL(negativeMonths[0].expectedRevenue)}</b> naquele mês.{' '}
                  <a href="#projecao" className="font-semibold underline">Ver projeção ↓</a>
                </p>
              </div>
            )}

            {/* ── Fluxo + Categorias ── */}
            <div className="mb-4 grid gap-4 lg:grid-cols-[1.9fr_1fr]">
              <section className="panel" aria-label="Receita versus despesa">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Receita × Despesa</h2>
                  <div className="flex gap-4 text-[13px] text-[var(--muted)]">
                    <span className="inline-flex items-center gap-1.5"><i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#2dd4ee]" />Receita</span>
                    <span className="inline-flex items-center gap-1.5"><i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#fb923c]" />Despesa</span>
                  </div>
                </div>
                <RevenueChart history={summary.history} />
                <p className="mt-3.5 text-[13px] text-[var(--faint)]">
                  Nos últimos 6 meses a receita cobriu as despesas em todos eles.
                </p>
              </section>

              <section className="panel" aria-label="Gasto por categoria">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Gasto por categoria</h2>
                  <span className="font-mono text-[12.5px] text-[var(--faint)]">nos cartões</span>
                </div>
                {(() => {
                  const total = summary.categories.reduce((a, c) => a + c.amount, 0);
                  return summary.categories.map((c) => {
                    const pct = Math.round((c.amount / total) * 100);
                    return (
                      <div key={c.categoryId} className="mb-[15px] last:mb-0.5">
                        <div className="mb-[7px] flex items-baseline justify-between gap-2.5 text-[14px]">
                          <span className="flex items-center gap-2.5 font-medium">
                            <i className="h-[9px] w-[9px] flex-none rounded-[3px]" style={{ background: c.color }} />
                            {c.name}
                          </span>
                          <span className="font-mono text-[13.5px] text-[var(--muted)]">
                            <b className="font-semibold text-[var(--txt)]">{formatBRL(c.amount)}</b> · {pct}%
                          </span>
                        </div>
                        <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%`, background: c.color }} /></div>
                      </div>
                    );
                  });
                })()}
              </section>
            </div>

            {/* ── Cartões ── */}
            <section id="cartoes" aria-label="Cartões de crédito" className="mb-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3 px-1">
                <h2 className="text-[19px] font-bold">Seus cartões</h2>
                <span className="font-mono text-[12.5px] text-[var(--faint)]">fatura atual · fechamento · vencimento · recorrente</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {data.cards.map((card) => {
                  const inv = summary.cards.find((c) => c.cardId === card.id);
                  const invoiceTotal = inv?.invoiceTotal ?? 0;
                  const usedPct = inv?.limitUsedPct ?? 0;
                  return (
                    <article key={card.id} className={`ccard cc-${card.gradient}`}>
                      <div className="relative z-[1] flex items-start justify-between">
                        <div className="text-[17px] font-extrabold leading-[1.15]">
                          {card.name}
                          <small className="mt-[3px] block text-[11.5px] font-medium uppercase tracking-[0.06em] opacity-75">{card.variant}</small>
                        </div>
                        <div className="h-7 w-[38px] flex-none rounded-md bg-[linear-gradient(135deg,#f6d67c,#c9a227)] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]" aria-hidden="true" />
                      </div>
                      <div className="relative z-[1] mt-4 font-mono text-[14px] tracking-[0.14em] opacity-90">•••• •••• •••• {card.last4}</div>
                      <div className="relative z-[1] mt-auto">
                        <div className="font-mono text-[11px] uppercase tracking-[0.1em] opacity-70">Fatura atual</div>
                        <div className="mt-[3px] font-mono text-[23px] font-bold">{formatBRL(invoiceTotal)}</div>
                      </div>
                      <div className="relative z-[1] mt-[13px] flex flex-wrap gap-2">
                        <span className="rounded-[7px] border border-white/20 bg-black/30 px-2.5 py-1 font-mono text-[11.5px]">Fecha dia {card.closeDay}</span>
                        <span className="rounded-[7px] border border-white/20 bg-black/30 px-2.5 py-1 font-mono text-[11.5px]">Vence dia {card.dueDay}</span>
                        <span className="rounded-[7px] border border-white/20 bg-black/30 px-2.5 py-1 font-mono text-[11.5px]">Recorrente {formatBRL(card.recurringCost)}</span>
                      </div>
                      <div className="relative z-[1] mt-[13px]">
                        <div className="h-1.5 overflow-hidden rounded-full bg-black/35"><div className="h-full bg-white/90" style={{ width: `${usedPct}%` }} /></div>
                        <p className="mt-1.5 font-mono text-[11.5px] opacity-80">Limite {formatBRL(card.limit)} · {usedPct}% na fatura</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* ── Parcelas + Contas fixas ── */}
            <div className="mb-4 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
              <section id="parcelas" className="panel" aria-label="Parcelas em aberto">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Parcelas em aberto</h2>
                  <span className="font-mono text-[12.5px] text-[var(--faint)]">{formatBRL(summary.installmentsMonthly)}/mês</span>
                </div>
                {data.installments.length === 0 && <p className="text-[14px] text-[var(--muted)]">Nenhuma parcela ativa neste mês.</p>}
                {data.installments.map((p) => {
                  const pctDone = Math.round((p.current / p.total) * 100);
                  return (
                    <div key={p.id} className="border-b border-[var(--line-soft)] py-[15px] last:border-b-0 last:pb-0.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2.5 text-[15px] font-semibold">
                            {p.name}
                            <span className="rounded-md border border-[rgba(45,212,238,0.25)] bg-[var(--cyan-dim)] px-2 py-[3px] font-mono text-[11px] text-[var(--cyan)]">{p.cardName}</span>
                          </div>
                          <div className="mt-[3px] text-[13px] text-[var(--muted)]">
                            Parcela {p.current} de {p.total} · termina em {p.total - p.current} meses
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-[16px] font-bold">{formatBRL(p.monthlyAmount)}<span className="text-[12px] text-[var(--faint)]">/mês</span></div>
                          <div className="mt-[3px] font-mono text-[12px] text-[var(--faint)]">faltam {formatBRL(p.remainingAmount)}</div>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center gap-3">
                        <div className="bar-track flex-1"><div className="bar-fill bg-[linear-gradient(90deg,#0e7490,var(--cyan))]" style={{ width: `${pctDone}%` }} /></div>
                        <span className="whitespace-nowrap font-mono text-[12px] text-[var(--muted)]">{pctDone}% pago</span>
                      </div>
                    </div>
                  );
                })}
              </section>

              <section id="contas-fixas" className="panel" aria-label="Contas fixas">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Contas fixas do mês</h2>
                  <span className="font-mono text-[12.5px] text-[var(--faint)]">fora do cartão</span>
                </div>
                {data.fixedBills.map((f) => (
                  <div key={f.id} className="flex items-center gap-3 border-b border-[var(--line-soft)] py-[11px] last:border-b-0">
                    <div className="flex h-[46px] w-[46px] flex-none flex-col items-center justify-center rounded-[13px] border border-[var(--line-soft)] bg-[var(--panel2)]">
                      <b className="font-mono text-[16px] leading-none">{f.day}</b>
                      <small className="mt-0.5 text-[9.5px] uppercase tracking-[0.1em] text-[var(--faint)]">dia</small>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14.5px] font-semibold">{f.name}</div>
                      <div className="mt-px text-[12.5px] text-[var(--faint)]">{f.detail}</div>
                    </div>
                    <div className="whitespace-nowrap font-mono text-[14.5px] font-semibold">{formatBRL(f.amount)}</div>
                  </div>
                ))}
                <div className="mt-3.5 flex items-center justify-between border-t border-dashed border-[var(--line)] pt-3.5 text-[14px] text-[var(--muted)]">
                  <span>Total de contas fixas</span>
                  <b className="font-mono text-[17px] text-[var(--txt)]">{formatBRL(summary.totalFixed)}</b>
                </div>

                <ul className="mt-[18px] border-t border-[var(--line-soft)] pt-4">
                  <h3 className="mb-2.5 font-mono text-[13px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">Fechamento do mês</h3>
                  {data.checklist.map((item) => (
                    <li key={item.id} className={`flex items-center gap-2.5 py-1.5 text-[14px] ${item.status === 'pending' ? 'text-[var(--muted)]' : 'text-[var(--txt)]'}`}>
                      <span
                        className={`flex h-[21px] w-[21px] flex-none items-center justify-center rounded-[7px] border ${
                          item.status === 'done'
                            ? 'border-[rgba(163,230,53,0.4)] bg-[rgba(163,230,53,0.14)] text-[var(--lime)]'
                            : item.status === 'partial'
                              ? 'border-[rgba(251,191,36,0.45)] bg-[rgba(251,191,36,0.12)] text-[var(--amber)]'
                              : 'border-[var(--line)] text-transparent'
                        }`}
                      >
                        {item.status === 'done' ? '✓' : item.status === 'partial' ? '◐' : '·'}
                      </span>
                      {item.label}
                      <span className="ml-auto font-mono text-[12px] text-[var(--faint)]">{item.detail}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            {/* ── Projeção ── */}
            <section id="projecao" className="panel mb-4" aria-label="Projeção de faturas futuras">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Projeção futura — quanto já está comprometido</h2>
                <span className="font-mono text-[12.5px] text-[var(--faint)]">parcelas + recorrentes + contas fixas previstas</span>
              </div>
              <div className="grid h-[180px] grid-cols-12 items-end gap-1 sm:h-[210px] sm:gap-2">
                {(() => {
                  const max = Math.max(...data.projection.map((p) => p.committed), 12000);
                  return data.projection.map((p) => {
                    const h = Math.max(9, Math.round((p.committed / max) * 100));
                    return (
                      <div key={p.month} className="flex h-full min-w-0 flex-col items-center justify-end gap-2">
                        {p.startsNegative && (
                          <span className="whitespace-nowrap rounded-[5px] bg-[var(--rose)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-[0.04em] text-[#2b060d]">
                            NEGATIVO
                          </span>
                        )}
                        <span className={`whitespace-nowrap font-mono text-[10.5px] text-[var(--muted)] ${p.startsNegative ? 'font-bold text-[var(--rose)]' : ''} hidden sm:block`}>
                          {formatBRLShort(p.committed)}
                        </span>
                        <div
                          className={`proj-bar ${p.startsNegative ? 'neg' : ''}`}
                          style={{ height: `${h}%` }}
                          title={`${monthLabel(p.month)}: ${formatBRL(p.committed)} já comprometidos`}
                        />
                        <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-[var(--faint)]">{p.label.split(' ')[0]}</span>
                      </div>
                    );
                  });
                })()}
              </div>
              <div className="mt-[18px] flex flex-wrap gap-x-[22px] gap-y-2.5 border-t border-[var(--line-soft)] pt-4 text-[13px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-2"><i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[var(--cyan)]" />Dentro da receita prevista</span>
                <span className="inline-flex items-center gap-2"><i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[var(--rose)]" />Acima da receita — mês já começa negativo</span>
                <span className="ml-auto font-mono">Receita prevista: {formatBRL(14000)}/mês · jul: {formatBRL(9800)}</span>
              </div>
            </section>

            {/* ── Pluggy ── */}
            <PluggyPanel />

            <footer className="mt-6 text-center text-[13px] leading-relaxed text-[var(--faint)]">
              Modelo visual com dados fictícios, criado para demonstrar o formato do dashboard.
              <br />
              Na versão com seus dados, cada número viria dos seus cartões, contas e receitas reais.
            </footer>
          </div>
        )
      )}

      <BottomNav />
    </div>
  );
}
