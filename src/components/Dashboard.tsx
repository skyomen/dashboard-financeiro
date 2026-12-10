'use client';

import { useCallback, useEffect, useState } from 'react';
import { currentMonthKey, formatBRL, monthLabel } from '@/lib/month';
import type { DashboardData } from '@/lib/types';
import ThemeToggle from '@/components/ThemeToggle';
import MonthSelector from '@/components/MonthSelector';
import RevenueChart from '@/components/RevenueChart';
import MoneyTimeline from '@/components/MoneyTimeline';
import ProjectionChart from '@/components/ProjectionChart';
import CardsPage from '@/components/CardsPage';
import PluggyConnections from '@/components/PluggyConnections';
import PluggyPanel from '@/components/PluggyPanel';
import TransactionsPage from '@/components/TransactionsPage';
import FixedBillsPage from '@/components/FixedBillsPage';
import BottomNav from '@/components/BottomNav';

/** Páginas do dashboard — cada uma mostra só o que é relevante dela. */
export type Page = 'visao' | 'movimentacoes' | 'projecao' | 'cartoes' | 'parcelas' | 'contas';

const PAGES: { id: Page; label: string }[] = [
  { id: 'visao', label: 'Visão geral' },
  { id: 'movimentacoes', label: 'Movimentações' },
  { id: 'projecao', label: 'Projeção' },
  { id: 'cartoes', label: 'Cartões' },
  { id: 'parcelas', label: 'Parcelas' },
  { id: 'contas', label: 'Contas fixas' },
];

const PAGE_META: Record<Page, { title: string; subtitle: string }> = {
  visao: {
    title: 'Visão geral',
    subtitle: 'Saldo do mês, receitas, despesas e gastos por categoria.',
  },
  movimentacoes: {
    title: 'Movimentações',
    subtitle: 'Tudo que entrou e saiu no mês — marque o que é recorrente ou fixo.',
  },
  projecao: {
    title: 'Projeção',
    subtitle: 'Os próximos 5 anos: planejado vs. realizado, mês a mês.',
  },
  cartoes: {
    title: 'Cartões',
    subtitle: 'Limite consumido, disponível, ciclo da fatura e as conexões Pluggy dos cartões.',
  },
  parcelas: {
    title: 'Parcelas',
    subtitle: 'Compras parceladas em aberto e quanto falta pagar.',
  },
  contas: {
    title: 'Contas fixas',
    subtitle: 'Contas do mês fora do cartão e o fechamento do mês.',
  },
};

export default function Dashboard({ initialPage }: { initialPage?: Page } = {}) {
  const [month, setMonth] = useState<string>(currentMonthKey());
  const [page, setPage] = useState<Page>(initialPage ?? 'visao');
  const [cardFilter, setCardFilter] = useState<string>('all'); // 'all' ou cardId
  const [data, setData] = useState<
    (DashboardData & { provider?: 'mock' | 'db'; isEmpty?: boolean }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (m: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard?month=${m}&projectionMonths=60`);
      const json = (await res.json()) as DashboardData & {
        error?: string;
        provider?: 'mock' | 'db';
        isEmpty?: boolean;
      };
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
  // Só meses futuros contam para o alerta — meses passados já aconteceram.
  const negativeMonths = data?.projection.filter((p) => p.startsNegative && p.month >= month) ?? [];
  const isMock = data?.provider === 'mock';
  const isEmpty = data?.isEmpty ?? false;
  const meta = PAGE_META[page];
  const monthName = monthLabel(month).split(' de ')[0];

  return (
    <div className="relative z-[1] mx-auto max-w-[1240px] px-4 pb-28 pt-5 sm:px-5 sm:pt-7 md:pb-14">
      {/* ── Cabeçalho ── */}
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(26px,4.5vw,38px)] font-extrabold leading-[1.05] tracking-[-0.02em]">
            {meta.title} <span className="text-[var(--cyan)]">· {monthName}</span>
          </h1>
          <p className="mt-2 max-w-[52ch] text-[15px] text-[var(--muted)]">{meta.subtitle}</p>
          {isMock && (
            <span className="mt-3 inline-flex items-center gap-2 rounded-full border border-[rgba(242,184,75,0.35)] bg-[rgba(242,184,75,0.08)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--amber)]">
              <span className="h-[7px] w-[7px] rounded-full bg-[var(--amber)] shadow-[0_0_10px_var(--amber)]" />
              Modelo visual · dados fictícios
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <MonthSelector month={month} onChange={setMonth} />
          <ThemeToggle />
        </div>
      </header>

      {/* ── Abas de páginas ── */}
      <nav aria-label="Páginas do dashboard" className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {PAGES.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPage(p.id)}
            aria-current={page === p.id ? 'page' : undefined}
            className="page-tab"
          >
            {p.label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="mb-5 rounded-2xl border border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] px-5 py-4 text-[14.5px] text-[var(--rose)]" role="alert">
          {error}
        </div>
      )}

      {!loading && data && isEmpty && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-[rgba(86,182,232,0.4)] bg-[rgba(86,182,232,0.08)] px-5 py-4" role="note">
          <p className="m-0 flex-1 text-[14.5px] leading-relaxed text-[var(--txt)]">
            <b>Nenhum dado ainda</b> — conecte sua conta via Pluggy ou cadastre manualmente.
            Até lá, os números ficam em zero: nada aqui é inventado.
          </p>
          <button
            type="button"
            onClick={() => setPage('cartoes')}
            className="flex-none rounded-full border border-[var(--cyan)] bg-[var(--cyan-dim)] px-4 py-2 text-[13.5px] font-semibold text-[var(--cyan)]"
          >
            Conectar conta →
          </button>
        </div>
      )}

      {loading && !data ? (
        <p className="py-16 text-center text-[var(--muted)]">Carregando o mês…</p>
      ) : (
        summary &&
        data && (
          <div className="fade" key={page}>
            {/* ── Alerta de mês negativo (visão geral e projeção) ── */}
            {(page === 'visao' || page === 'projecao') && negativeMonths.length > 0 && (
              <div className="mb-5 flex items-start gap-3.5 rounded-2xl border border-[rgba(242,184,75,0.4)] bg-[linear-gradient(90deg,rgba(242,184,75,0.12),rgba(242,184,75,0.03))] px-5 py-4" role="note">
                <span aria-hidden="true" className="mt-0.5 flex-none text-[var(--amber)]">⚠</span>
                <p className="m-0 text-[14.5px] leading-relaxed text-[var(--amber)]">
                  <b>{monthLabel(negativeMonths[0].month)} já começa no vermelho:</b> as despesas já
                  comprometidas somam <b>{formatBRL(negativeMonths[0].committed)}</b> contra uma receita
                  estimada de <b>{formatBRL(negativeMonths[0].expectedRevenue)}</b> naquele mês.
                  {negativeMonths.length > 1 && (
                    <>
                      {' '}
                      Além dele, outros <b>{negativeMonths.length - 1}</b>{' '}
                      {negativeMonths.length - 1 === 1 ? 'mês' : 'meses'} nos próximos 5 anos também{' '}
                      {negativeMonths.length - 1 === 1 ? 'começa' : 'começam'} no vermelho.
                    </>
                  )}{' '}
                  {page === 'visao' && (
                    <button type="button" onClick={() => setPage('projecao')} className="font-semibold underline">
                      Ver projeção ↓
                    </button>
                  )}
                </p>
              </div>
            )}

            {/* ═══ VISÃO GERAL ═══ */}
            {page === 'visao' && (
              <>
                {/* Saldo em destaque, estilo Revolut: um número grande e o resto em linha */}
                <section className="panel kpi-hero mb-4" aria-label="Saldo previsto do mês">
                  <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
                    Saldo previsto · {monthLabel(month)}
                  </div>
                  <div className="kpi-value mt-2 font-mono text-[clamp(30px,5vw,44px)] font-bold tracking-[-0.02em]">
                    {formatBRL(summary.projectedBalance)}
                  </div>
                  <div className="mt-1 text-[14px] text-[var(--muted)]">
                    Sobra de <b className="text-[var(--txt)]">{summary.balancePct}%</b> da receita depois de tudo pago
                  </div>
                  <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[var(--line-soft)] pt-4">
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--muted)]">Receita</div>
                      <div className="mt-1 font-mono text-[clamp(14px,2vw,18px)] font-semibold">
                        {formatBRL(summary.revenue)}{' '}
                        <span className={`rounded-md px-1.5 py-0.5 text-[11px] ${summary.revenueDeltaUp ? 'bg-[rgba(123,196,127,0.12)] text-[var(--lime)]' : 'bg-[rgba(242,139,154,0.12)] text-[var(--rose)]'}`}>
                          {summary.revenueDelta}
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--muted)]">A pagar em {monthName.toLowerCase()}</div>
                      <div className="mt-1 font-mono text-[clamp(14px,2vw,18px)] font-semibold">{formatBRL(summary.totalToPay)}</div>
                      <div className="mt-0.5 text-[12px] text-[var(--faint)]">
                        Faturas que vencem em {monthName.toLowerCase()} {formatBRL(summary.totalCards)} + fixas {formatBRL(summary.totalFixed)}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--muted)]">Parcelas</div>
                      <div className="mt-1 font-mono text-[clamp(14px,2vw,18px)] font-semibold">{formatBRL(summary.installmentsMonthly)}/mês</div>
                      <div className="mt-0.5 text-[12px] text-[var(--faint)]">
                        {formatBRL(summary.installmentsOpenTotal)} em {summary.installmentsCount} compras
                      </div>
                    </div>
                  </div>
                </section>

                {/* ── Linha do tempo do dinheiro ── */}
                <MoneyTimeline summary={summary} />

                {/* ── Fluxo + Categorias ── */}
                <div className="mb-4 grid gap-4 lg:grid-cols-[1.9fr_1fr]">
                  <section className="panel" aria-label="Receita versus despesa">
                    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                      <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Receita × Despesa</h2>
                      <div className="flex gap-4 text-[13px] text-[var(--muted)]">
                        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#56b6e8]" />Receita</span>
                        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-[11px] w-[11px] rounded-[3px] bg-[#f2a06b]" />Despesa</span>
                      </div>
                    </div>
                    <RevenueChart history={summary.history} />
                    <p className="mt-3.5 text-[13px] text-[var(--faint)]">
                      {summary.history.every((h) => h.revenue >= h.expense)
                        ? 'Nos últimos 6 meses a receita cobriu as despesas em todos eles.'
                        : 'Em alguns dos últimos 6 meses a despesa passou da receita — veja na linha do tempo onde o saldo ficou negativo.'}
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

                {/* ── Pluggy ── */}
                <PluggyPanel />
              </>
            )}

            {/* ═══ MOVIMENTAÇÕES ═══ */}
            {page === 'movimentacoes' && (
              <TransactionsPage month={month} cards={data.cards} />
            )}

            {/* ═══ PROJEÇÃO ═══ */}
            {page === 'projecao' && (
              <ProjectionChart projection={data.projection} referenceMonth={month} />
            )}

            {/* ═══ CARTÕES ═══ */}
            {page === 'cartoes' && (
              <>
                <PluggyConnections />
                <CardsPage cards={data.cards} invoices={summary.cards} installments={data.installments} onChanged={() => void load(month)} />
              </>
            )}

            {/* ═══ PARCELAS ═══ */}
            {page === 'parcelas' && (
              <section className="panel" aria-label="Parcelas em aberto">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Parcelas em aberto</h2>
                  {(() => {
                    const shown = (cardFilter === 'all' ? data.installments : data.installments.filter((p) => p.cardId === cardFilter));
                    const openTotal = shown.reduce((a, b) => a + b.remainingAmount + b.monthlyAmount, 0);
                    const monthly = shown.reduce((a, b) => a + b.monthlyAmount, 0);
                    return (
                      <span className="font-mono text-[12.5px] text-[var(--faint)]">
                        {formatBRL(openTotal)} restantes · {formatBRL(monthly)}/mês
                      </span>
                    );
                  })()}
                </div>

                {/* Filtro por cartão */}
                <div className="mb-2 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Filtrar parcelas por cartão">
                  <button
                    type="button"
                    onClick={() => setCardFilter('all')}
                    aria-pressed={cardFilter === 'all'}
                    className={`flex-none rounded-full border px-3.5 py-2 text-[13.5px] font-semibold transition ${
                      cardFilter === 'all'
                        ? 'border-[var(--cyan)] bg-[var(--cyan-dim)] text-[var(--cyan)]'
                        : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--txt)]'
                    }`}
                  >
                    Todos
                  </button>
                  {data.cards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCardFilter(c.id)}
                      aria-pressed={cardFilter === c.id}
                      className={`flex-none rounded-full border px-3.5 py-2 text-[13.5px] font-semibold transition ${
                        cardFilter === c.id
                          ? 'border-[var(--cyan)] bg-[var(--cyan-dim)] text-[var(--cyan)]'
                          : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--txt)]'
                      }`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
                <p className="mb-1 text-[12.5px] text-[var(--faint)]">
                  Ordenadas das que estão para acabar para as mais longe de acabar.
                </p>

                {(() => {
                  // Das que estão para acabar → mais longe de acabar (menos restantes primeiro).
                  const shown = (cardFilter === 'all' ? [...data.installments] : data.installments.filter((p) => p.cardId === cardFilter))
                    .sort((a, b) => (a.total - a.current) - (b.total - b.current) || a.name.localeCompare(b.name, 'pt-BR'));
                  if (shown.length === 0) {
                    return <p className="py-4 text-[14px] text-[var(--muted)]">Nenhuma parcela ativa neste filtro.</p>;
                  }
                  return shown.map((p) => {
                    const pctDone = Math.round((p.current / p.total) * 100);
                    const remainingCount = p.total - p.current;
                    return (
                      <div key={p.id} className="border-b border-[var(--line-soft)] py-[15px] last:border-b-0 last:pb-0.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2.5 text-[15px] font-semibold">
                              {p.name}
                              <span className="rounded-md border border-[rgba(86,182,232,0.25)] bg-[var(--cyan-dim)] px-2 py-[3px] font-mono text-[11px] text-[var(--cyan)]">{p.cardName}</span>
                              {remainingCount === 0 && (
                                <span className="rounded-md border border-[rgba(123,196,127,0.4)] bg-[rgba(123,196,127,0.12)] px-2 py-[3px] font-mono text-[11px] text-[var(--lime)]">Última parcela</span>
                              )}
                            </div>
                            <div className="mt-[3px] text-[13px] text-[var(--muted)]">
                              Parcela {p.current} de {p.total} · {remainingCount === 0 ? 'termina este mês' : `termina em ${remainingCount} ${remainingCount === 1 ? 'mês' : 'meses'}`}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono text-[16px] font-bold">{formatBRL(p.monthlyAmount)}<span className="text-[12px] text-[var(--faint)]">/mês</span></div>
                            <div className="mt-[3px] font-mono text-[12px] text-[var(--faint)]">faltam {formatBRL(p.remainingAmount)}</div>
                          </div>
                        </div>
                        <div className="mt-2.5 flex items-center gap-3">
                          <div className="bar-track flex-1"><div className="bar-fill bg-[linear-gradient(90deg,#0b7ea6,var(--cyan))]" style={{ width: `${pctDone}%` }} /></div>
                          <span className="whitespace-nowrap font-mono text-[12px] text-[var(--muted)]">{pctDone}% pago</span>
                        </div>
                      </div>
                    );
                  });
                })()}
              </section>
            )}

            {/* ═══ CONTAS FIXAS + FECHAMENTO ═══ */}
            {page === 'contas' && (
              <>
                <FixedBillsPage month={month} cards={data.cards} onChanged={() => void load(month)} />

                <section className="panel mt-4" aria-label="Fechamento do mês">
                  <h3 className="mb-2.5 font-mono text-[13px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">Fechamento do mês</h3>
                  <ul className="m-0 list-none p-0">
                    {data.checklist.map((item) => (
                      <li key={item.id} className={`flex items-center gap-2.5 py-1.5 text-[14px] ${item.status === 'pending' ? 'text-[var(--muted)]' : 'text-[var(--txt)]'}`}>
                        <span
                          className={`flex h-[21px] w-[21px] flex-none items-center justify-center rounded-[7px] border ${
                            item.status === 'done'
                              ? 'border-[rgba(123,196,127,0.4)] bg-[rgba(123,196,127,0.14)] text-[var(--lime)]'
                              : item.status === 'partial'
                                ? 'border-[rgba(242,184,75,0.45)] bg-[rgba(242,184,75,0.12)] text-[var(--amber)]'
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
              </>
            )}

            <footer className="mt-6 text-center text-[13px] leading-relaxed text-[var(--faint)]">
              {isMock ? (
                <>
                  Modelo visual com dados fictícios, criado para demonstrar o formato do dashboard.
                  <br />
                  Na versão com seus dados, cada número viria dos seus cartões, contas e receitas reais.
                </>
              ) : (
                <>Os números acima vêm dos seus dados no banco — cartões, contas e receitas reais.</>
              )}
            </footer>
          </div>
        )
      )}

      <BottomNav page={page} onChange={setPage} />
    </div>
  );
}
