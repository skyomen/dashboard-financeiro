'use client';

/**
 * Deck de Análise — overlay de 6 slides da versão 2, Fase 5 do porto.
 *
 * A apresentação da prévia (dashboard-financeiro-segunda-view,
 * #ov-analysis), aberta pelo ícone de Análise do topo: 1 Resumo, 2 Donut
 * de categorias, 3 Ritmo, 4 Maiores gastos, 5 O que ainda vem,
 * 6 Patrimônio + projeção 60m interativa (com scrub). Avança pelo botão
 * Próximo (no último, Concluir fecha), volta pela seta ou deslizando
 * para o lado; a barra segmentada e o contador mostram a posição.
 *
 * Zero dados fictícios: mesmos dados da aba Análise (summary +
 * transactions + projection real + metas + patrimônio). O alerta do
 * slide 6 só existe quando `projection[].startsNegative` é true — o
 * "março de 2027 começa negativo" da prévia era inventado e some.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBRL, monthLabel } from '@/lib/month';
import type {
  AccountSummary,
  CategoryGoal,
  InvestmentPosition,
  PhysicalAsset,
  Transaction,
} from '@/lib/types';
import type { DashboardResponse } from '@/lib/v2/api';
import {
  computeRitmo,
  computeWealth,
  firstNegativeMonth,
  futureProjection,
  monthLabelLong,
  monthRelation,
  topSpending,
  txOriginLabel,
  upcomingFromTimeline,
} from '@/lib/v2/analysis';
import ProjScrubChart from './ProjScrubChart';
import { IconClose } from './icons';

export interface AnalysisDeckProps {
  open: boolean;
  onClose: () => void;
  month: string;
  data: DashboardResponse | null;
  transactions: Transaction[];
  accounts: AccountSummary[];
  physicalAssets: PhysicalAsset[];
  investmentPositions: InvestmentPosition[];
  goals: CategoryGoal[];
  onOpenCashFlow: () => void;
}

const DECK_N = 6;

function fmtSigned(value: number): string {
  return `${value >= 0 ? '+' : '−'}${formatBRL(Math.abs(value))}`;
}

export default function AnalysisDeck(props: AnalysisDeckProps) {
  const { open, onClose, month, data, transactions, accounts, physicalAssets, investmentPositions, goals, onOpenCashFlow } = props;

  /* ── Overlay: montagem + zoom de entrada / reverso ao fechar ── */
  const [visible, setVisible] = useState(false);
  const [animIn, setAnimIn] = useState(false);
  useEffect(() => {
    if (open) {
      setVisible(true);
      const t = window.setTimeout(() => setAnimIn(true), 40);
      return () => window.clearTimeout(t);
    }
    if (!visible) return;
    setAnimIn(false);
    const t = window.setTimeout(() => setVisible(false), 340);
    return () => window.clearTimeout(t);
  }, [open, visible]);

  const [idx, setIdx] = useState(0);
  useEffect(() => {
    if (open) setIdx(0);
  }, [open ]);
  const [projIdx, setProjIdx] = useState(0);
  useEffect(() => {
    if (open) setProjIdx(0);
  }, [open ]);

  const summary = data?.summary;
  const relation = monthRelation(month);
  const monthName = monthLabel(month).toLowerCase();

  const cardNames = useMemo(
    () => (data?.cards ?? []).flatMap((c) => [c.name, c.bankName ?? '']),
    [data],
  );
  const ritmo = useMemo(
    () =>
      computeRitmo(
        transactions,
        month,
        goals,
        (data?.cards.length ?? 0) > 0,
        summary?.heroTotal ?? summary?.totalCards,
        cardNames,
      ),
    [transactions, month, goals, data, summary, cardNames],
  );
  const categories = useMemo(
    () => [...(summary?.categories ?? [])].sort((a, b) => b.amount - a.amount),
    [summary],
  );
  const totalCategories = summary?.spendTotal ?? categories.reduce((s, c) => s + c.amount, 0);
  const revenue = summary?.revenue ?? 0;
  // §8.15: principal = fatura do ciclo (ritmo.spentSoFar = hero);
  // fluxo/donut na base do total geral rotulado.
  const generalTotal = summary?.generalTotal ?? summary?.totalExpenses ?? ritmo.spentSoFar;
  const kept = revenue - generalTotal;
  const keptPct = revenue > 0 ? Math.round((kept / revenue) * 100) : 0;

  const cardNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data?.cards ?? []) map.set(c.id, c.name);
    return map;
  }, [data]);
  const top = useMemo(
    () => topSpending(transactions, 5, (data?.cards.length ?? 0) > 0, cardNames),
    [transactions, data, cardNames],
  );

  const upcoming = useMemo(() => upcomingFromTimeline(summary, month), [summary, month]);
  const wealth = useMemo(() => computeWealth(accounts, physicalAssets, investmentPositions), [accounts, physicalAssets, investmentPositions]);
  const future60 = useMemo(() => futureProjection(data?.projection ?? [], month), [data, month]);
  const firstNeg = useMemo(() => firstNegativeMonth(future60), [future60]);

  /* ── Deslizar para o lado (toque) ── */
  const touchX = useRef<number | null>(null);
  function onTouchStart(e: React.TouchEvent) {
    touchX.current = e.touches[0].clientX;
  }
  function onTouchEnd(e: React.TouchEvent) {
    if (touchX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) < 60) return;
    if (dx < 0) setIdx((i) => Math.min(DECK_N - 1, i + 1));
    else setIdx((i) => Math.max(0, i - 1));
  }

  function go(i: number) {
    setIdx(Math.max(0, Math.min(DECK_N - 1, i)));
  }

  if (!visible) return null;

  /* ── Donut (slide 2): segmentos por categoria, como na prévia ── */
  const C = 2 * Math.PI * 80;
  let off = 0;
  const donutSegs = categories
    .map((c) => {
      const frac = totalCategories > 0 ? c.amount / totalCategories : 0;
      if (frac <= 0) return null;
      const len = Math.max(0, frac * C - 3);
      const seg = (
        <circle
          key={c.categoryId}
          cx={100}
          cy={100}
          r={80}
          fill="none"
          stroke={c.color || '#6ea8ff'}
          strokeWidth={26}
          strokeDasharray={`${len.toFixed(1)} ${(C - len).toFixed(1)}`}
          strokeDashoffset={(-off).toFixed(1)}
          transform="rotate(-90 100 100)"
        />
      );
      off += frac * C;
      return seg;
    })
    .filter(Boolean);

  const aheadShown = upcoming.items.slice(0, 6);
  const aheadHidden = upcoming.items.length - aheadShown.length;
  const projPoint = future60.length > 0 ? future60[Math.max(0, Math.min(projIdx, future60.length - 1))] : null;

  return (
    <div className={`overlay ov-home open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}>
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
        <div className="topbar">
          <span className="tb-blur tb-l3" />
          <span className="tb-blur tb-l4" />
          <span className="tb-blur tb-l5" />
          <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar Análise">
            <IconClose />
          </button>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Análise</p>
          <span style={{ flex: 1 }} />
          <span className="deck-count">
            {idx + 1} de {DECK_N}
          </span>
        </div>

        <div className="deck" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <div className="deck-track" style={{ transform: `translateX(-${idx * 100}%)` }}>
            {/* ── 1 · Resumo ── */}
            <div className="deck-slide">
              <p className="deck-kicker">
                Resumo · <span>{monthName}</span>
              </p>
              <p className="deck-phrase">
                {kept >= 0 ? (
                  <>
                    Você guardou <strong>{keptPct}%</strong> de tudo que entrou.
                  </>
                ) : (
                  <>
                    As despesas passaram a receita em <strong>{Math.abs(keptPct)}%</strong>.
                  </>
                )}
              </p>
              <p className="deck-big" style={kept < 0 ? { color: 'var(--red)' } : undefined}>
                {fmtSigned(kept)}
              </p>
              <p className="deck-cap">ficou no mês</p>
              <div className="sl-flow" aria-hidden="true">
                <i
                  style={{
                    width: `${revenue > 0 ? Math.min(100, Math.round((generalTotal / revenue) * 100)) : 0}%`,
                  }}
                />
              </div>
              <div className="sl-flow-lbls">
                <span>
                  Saiu (total geral) · <b>{formatBRL(generalTotal)}</b>
                </span>
                <span>
                  Entrou · <b>{formatBRL(revenue)}</b>
                </span>
              </div>
              {/* §8.15: número principal = fatura do ciclo (hero da
                  Home/Movimentações); "Saiu" é o total geral com
                  conta/manual e fixas, rotulado. */}
              {relation === 'current' && (
                <p style={{ fontSize: '13px', color: 'var(--ink-55)', textAlign: 'center', marginTop: 12 }}>
                  Fatura do ciclo até o momento: {formatBRL(ritmo.spentSoFar)} — o mesmo número da Home e de Movimentações.
                </p>
              )}
            </div>

            {/* ── 2 · Para onde foi o dinheiro ── */}
            <div className="deck-slide">
              <p className="deck-kicker">Para onde foi o dinheiro</p>
              <div className="sl-donut-wrap">
                <svg viewBox="0 0 200 200" role="img" aria-label="Gráfico de rosca dos gastos por categoria">
                  {donutSegs.length > 0 ? (
                    donutSegs
                  ) : (
                    <circle cx={100} cy={100} r={80} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth={26} />
                  )}
                </svg>
                <div className="sl-donut-center">
                  <span>{formatBRL(totalCategories)}</span>
                  <small>total geral do mês</small>
                </div>
              </div>
              {categories.length === 0 ? (
                <p style={{ textAlign: 'center', color: 'var(--ink-55)', fontSize: '15.5px', padding: '20px 0' }}>
                  Nenhuma despesa por categoria em {monthName}.
                </p>
              ) : (
                <div>
                  {categories.map((c) => {
                    const pct = totalCategories > 0 ? Math.round((c.amount / totalCategories) * 100) : 0;
                    return (
                      <div key={c.categoryId} className="sl-leg">
                        <i style={{ background: c.color || '#6ea8ff' }} />
                        <span className="nm">{c.name}</span>
                        <span className="pc">{pct}%</span>
                        <span className="vl">{formatBRL(c.amount)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ── 3 · Ritmo ── */}
            <div className="deck-slide">
              <p className="deck-kicker">Ritmo de gastos</p>
              <p className="deck-big">{formatBRL(ritmo.projectedEnd)}</p>
              <p className="deck-cap">
                {relation === 'past'
                  ? 'foi o total do mês fechado'
                  : `projeção por ritmo da fatura — até aqui ${formatBRL(ritmo.spentSoFar)} (número grande da Home)`}
              </p>
              <div className="sl-gauge">
                <div className="sl-gauge-head">
                  <span>Dias do mês</span>
                  <span>
                    {ritmo.elapsed} de {ritmo.daysInMonth}
                  </span>
                </div>
                <div className="bar" style={{ height: 10 }}>
                  <i style={{ width: `${Math.round((ritmo.elapsed / ritmo.daysInMonth) * 100)}%` }} />
                </div>
              </div>
              <div className="sl-gauge">
                <div className="sl-gauge-head">
                  <span>Gasto × previsto</span>
                  <span>
                    {ritmo.hasGoals
                      ? `${Math.min(100, Math.round((ritmo.spentSoFar / ritmo.previstoTotal) * 100))}% do previsto`
                      : 'sem metas definidas'}
                  </span>
                </div>
                <div className="bar" style={{ height: 10 }}>
                  <i
                    style={{
                      width: `${ritmo.hasGoals ? Math.min(100, Math.round((ritmo.spentSoFar / ritmo.previstoTotal) * 100)) : 0}%`,
                      background: ritmo.over ? 'linear-gradient(90deg,#ff6b5e,#ff9a8a)' : undefined,
                    }}
                  />
                </div>
              </div>
              <div className="sl-kpis">
                <div className="sl-kpi">
                  <p className="sl-kpi-lbl">Média por dia</p>
                  <p className="sl-kpi-val">{formatBRL(Math.round(ritmo.dailyAvg * 100) / 100)}</p>
                </div>
                <div className="sl-kpi">
                  <p className="sl-kpi-lbl">Status</p>
                  <p
                    className="sl-kpi-val"
                    style={{ color: !ritmo.hasGoals ? 'var(--ink-55)' : ritmo.over ? '#ffd98a' : 'var(--green-soft)' }}
                  >
                    {!ritmo.hasGoals ? 'Sem meta' : ritmo.over ? 'Acima do previsto' : 'Abaixo do previsto'}
                  </p>
                </div>
              </div>
            </div>

            {/* ── 4 · Maiores gastos ── */}
            <div className="deck-slide">
              <p className="deck-kicker">Maiores gastos</p>
              {top.length === 0 ? (
                <p style={{ textAlign: 'center', color: 'var(--ink-55)', fontSize: '15.5px', padding: '30px 0' }}>
                  Nenhum gasto lançado em {monthName}.
                </p>
              ) : (
                <div style={{ marginTop: 10 }}>
                  {top.map((t, i) => (
                    <div key={t.id} className="sl-top-row">
                      <span className="sl-rank">{i + 1}</span>
                      <span className="ds">{t.description}</span>
                      <span className="vl">{formatBRL(t.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ── 5 · O que ainda vem ── */}
            <div className="deck-slide">
              <p className="deck-kicker">O que ainda vem</p>
              <p className="deck-big">{formatBRL(upcoming.total)}</p>
              <p className="deck-cap">
                {upcoming.total > 0 ? 'em contas fixas e faturas até o fim do ciclo' : 'nada pendente neste mês'}
              </p>
              <div style={{ marginTop: 14 }}>
                {aheadShown.length === 0 ? (
                  <p style={{ textAlign: 'center', color: 'var(--ink-55)', fontSize: '15.5px', padding: '20px 0' }}>
                    {relation === 'past'
                      ? 'Este mês já fechou — nada mais a vencer.'
                      : 'Nada pendente neste mês.'}
                  </p>
                ) : (
                  aheadShown.map((it) => (
                    <div key={it.id} className="story-ahead-row">
                      <span className="story-day">{String(it.day).padStart(2, '0')}</span>
                      <div className="grow" style={{ flex: 1, minWidth: 0 }}>
                        <p className="t1" style={{ fontSize: 16, fontWeight: 600 }}>
                          {it.label}
                        </p>
                        <p className="t2" style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 1 }}>
                          {it.detail || `dia ${it.day} de ${monthName.split(' de ')[0]}`}
                        </p>
                      </div>
                      <p style={{ fontWeight: 700 }}>{formatBRL(it.amount)}</p>
                    </div>
                  ))
                )}
                {aheadHidden > 0 && (
                  <p style={{ textAlign: 'center', fontSize: '13.5px', color: 'var(--ink-55)', paddingTop: 10 }}>
                    e mais {aheadHidden} {aheadHidden === 1 ? 'compromisso' : 'compromissos'} no total acima
                  </p>
                )}
              </div>
            </div>

            {/* ── 6 · Fechamento ── */}
            <div className="deck-slide">
              <p className="deck-kicker">Fechamento</p>
              <p className="deck-big">{formatBRL(wealth.total)}</p>
              <p className="deck-cap">
                {wealth.physicalTotal > 0
                  ? 'de patrimônio hoje — contas, investimentos e bens físicos'
                  : 'em contas e investimentos hoje'}
              </p>
              {future60.length === 0 ? (
                <p style={{ textAlign: 'center', color: 'var(--ink-55)', fontSize: '15.5px', padding: '24px 0' }}>
                  Sem projeção para os próximos meses — os dados chegam com a sincronização do banco ou com os
                  lançamentos cadastrados no app.
                </p>
              ) : (
                <>
                  <div className="sl-proj-read" aria-live="polite">
                    <span className="dotp" aria-hidden="true" />
                    <span className="sl-proj-read-month">
                      {projPoint ? monthLabelLong(projPoint.month) : monthName}
                    </span>
                    <span className="sl-proj-read-val">
                      {projPoint ? formatBRL(projPoint.projectedBalance) : '—'}
                    </span>
                  </div>
                  <ProjScrubChart points={future60} selected={projIdx} onSelect={setProjIdx} />
                  <p className="sl-proj-hint">Toque e arraste no gráfico para posicionar a linha</p>
                </>
              )}
              {firstNeg && (
                <p className="sl-alert">
                  ⚠ {monthLabelLong(firstNeg.month)} começa negativo:{' '}
                  {fmtSigned(firstNeg.projectedBalance)}
                </p>
              )}
              <button
                type="button"
                className="cta ghosty"
                style={{ marginTop: 14 }}
                onClick={onOpenCashFlow}
              >
                Abrir a projeção completa
              </button>
            </div>
          </div>
        </div>

        <div className="deck-ui">
          <div className="deck-progress" aria-hidden="true">
            {Array.from({ length: DECK_N }, (_, i) => (
              <i key={i} className={i === idx ? 'on' : ''} />
            ))}
          </div>
          <div className="deck-nav">
            <button
              type="button"
              className={`deck-prev${idx === 0 ? ' off' : ''}`}
              onClick={() => go(idx - 1)}
              aria-label="Slide anterior"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14.5 5.5 8 12l6.5 6.5" />
              </svg>
            </button>
            {idx < DECK_N - 1 ? (
              <button type="button" className="deck-next" onClick={() => go(idx + 1)}>
                Próximo <span aria-hidden="true"> ›</span>
              </button>
            ) : (
              <button type="button" className="deck-next" onClick={onClose}>
                Concluir
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
