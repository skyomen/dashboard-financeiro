'use client';

/**
 * Fluxo de Caixa — overlay da versão 2, Fase 5 do porto.
 *
 * A página da prévia (dashboard-financeiro-segunda-view, #ov-projection):
 * herói com o saldo projetado no fim do período + o saldo real de hoje,
 * gráfico interativo com scrub (a mesma linha posicionável do slide de
 * Fechamento), horizonte 12/24/60 meses, três KPIs, um alerta enxuto
 * derivado da própria curva e a lista mês a mês (entra · sai · saldo).
 *
 * Zero dados fictícios: tudo sai de `projection[]` da API real
 * (`committed`, `expectedRevenue`, `projectedBalance`, `startsNegative`,
 * `actual` só em meses passados) + o saldo real das contas em BRL.
 * A série falsa `projSeries60()` da prévia (seno + queda de carro
 * inventada) nunca entra aqui — e o alerta só aparece quando um mês do
 * horizonte tem `startsNegative` de verdade: sem mês negativo, sem
 * alerta. Os totais do mês a mês são os mesmos da projeção — e o
 * "Comprometido 6 meses" de Parcelas soma os mesmos `committed` nos
 * mesmos 6 meses (item 9 da finalização, 2026-12-10).
 */
import { useEffect, useMemo, useState } from 'react';
import { formatBRL } from '@/lib/month';
import type { AccountSummary } from '@/lib/types';
import type { DashboardResponse } from '@/lib/v2/api';
import {
  computeWealth,
  firstNegativeMonth,
  futureProjection,
  monthAbbr,
  monthLabelLong,
} from '@/lib/v2/analysis';
import ProjScrubChart from './ProjScrubChart';
import { IconClose } from './icons';

export interface CashFlowV2Props {
  open: boolean;
  onClose: () => void;
  month: string;
  data: DashboardResponse | null;
  accounts: AccountSummary[];
}

type Horizon = 12 | 24 | 60;

function fmtSigned(value: number): string {
  return `${value >= 0 ? '+' : '−'}${formatBRL(Math.abs(value))}`;
}

export default function CashFlowV2(props: CashFlowV2Props) {
  const { open, onClose, month, data, accounts } = props;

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

  const [horizon, setHorizon] = useState<Horizon>(12);
  const [cfIdx, setCfIdx] = useState(0);
  useEffect(() => {
    if (open) setCfIdx(0);
  }, [open, horizon]);

  const future = useMemo(() => futureProjection(data?.projection ?? [], month), [data, month]);
  const slice = useMemo(() => future.slice(0, horizon), [future, horizon]);

  /* Saldo REAL de hoje: o mesmo `balanceBRL` do computeWealth único
     (contas em BRL não-investimento; nunca o primeiro ponto da série —
     a projeção é mensal, não um saldo acumulado). Contas INVESTMENT e
     posições entram SOMENTE em investimentos (item 6/tarefa 11) —
     nunca no saldo em contas, então o Fluxo não dobra investimento. */
  const realBalance = useMemo(() => computeWealth(accounts, []).balanceBRL, [accounts]);

  const final = slice.length > 0 ? slice[slice.length - 1] : null;
  const deltaFinal = final ? final.projectedBalance - realBalance : 0;

  const minPoint = useMemo(
    () => (slice.length > 0 ? slice.reduce((m, p) => (p.projectedBalance < m.projectedBalance ? p : m)) : null),
    [slice],
  );
  const drop = useMemo(() => {
    let worst = 0;
    let worstI = -1;
    for (let i = 1; i < slice.length; i++) {
      const d = slice[i].projectedBalance - slice[i - 1].projectedBalance;
      if (d < worst) {
        worst = d;
        worstI = i;
      }
    }
    return { value: worst, index: worstI };
  }, [slice]);
  const avgMonthly = useMemo(
    () => (slice.length > 0 ? slice.reduce((s, p) => s + p.projectedBalance, 0) / slice.length : 0),
    [slice],
  );

  /* Alerta: só quando o ponto mais baixo do horizonte é um mês que já
     começa negativo — derivado de `startsNegative`, nunca inventado. */
  const alertMonth = useMemo(() => firstNegativeMonth(slice), [slice]);

  /* Mês a mês: o mês atual abre a lista com o saldo REAL de hoje; os 12
     seguintes mostram entra (receita prevista) · sai (comprometido) e o
     saldo projetado no fim daquele mês, com a variação do mês. */
  const rows = useMemo(() => future.slice(1, 13), [future]);

  if (!visible) return null;

  const readPoint = slice.length > 0 ? slice[Math.max(0, Math.min(cfIdx, slice.length - 1))] : null;

  return (
    <div className={`overlay ov-cashflow open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}>
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
        <div className="topbar">
          <span className="tb-blur tb-l3" />
          <span className="tb-blur tb-l4" />
          <span className="tb-blur tb-l5" />
          <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar Fluxo de Caixa">
            <IconClose />
          </button>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Fluxo de caixa</p>
        </div>

        <div className="scroll no-nav">
          <h2 className="screen-title" style={{ fontSize: 30 }}>
            Fluxo de caixa
          </h2>

          <div className="card" style={{ marginTop: 16 }}>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', fontWeight: 600 }}>
              Saldo projetado no fim do período
            </p>
            <p style={{ fontSize: 41, fontWeight: 800, letterSpacing: '-.025em', lineHeight: 1.08, marginTop: 5 }}>
              {final ? formatBRL(final.projectedBalance) : '—'}
            </p>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 6 }}>
              <span style={{ color: deltaFinal >= 0 ? 'var(--green-soft)' : '#ff9a8a', fontWeight: 700 }}>
                {final ? fmtSigned(deltaFinal) : '—'}
              </span>{' '}
              <span>em {horizon} meses</span>
            </p>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 5 }}>
              Saldo real hoje ·{' '}
              <span style={{ color: '#fff', fontWeight: 700 }}>{formatBRL(realBalance)}</span>
            </p>

            {slice.length === 0 ? (
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', padding: '14px 0 4px' }}>
                Sem projeção para os próximos meses — os dados chegam com a sincronização do banco ou com os lançamentos
                cadastrados no app.
              </p>
            ) : (
              <>
                <div className="sl-proj-read" style={{ justifyContent: 'flex-start', marginTop: 18 }} aria-live="polite">
                  <span className="dotp" aria-hidden="true" />
                  <span className="sl-proj-read-month">
                    {readPoint ? monthLabelLong(readPoint.month) : '—'}
                  </span>
                  <span className="sl-proj-read-val">
                    {readPoint ? formatBRL(readPoint.projectedBalance) : '—'}
                  </span>
                </div>
                <ProjScrubChart points={slice} selected={cfIdx} onSelect={setCfIdx} showAxis />
                <div className="seg" style={{ margin: '14px 0 0' }} role="group" aria-label="Período da projeção">
                  {([12, 24, 60] as Horizon[]).map((h) => (
                    <button
                      key={h}
                      type="button"
                      className={horizon === h ? 'on' : ''}
                      onClick={() => setHorizon(h)}
                    >
                      {h} meses
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {slice.length > 0 && (
            <>
              <div className="cf-kpis" aria-label="Resumo do período">
                <div className="cf-kpi">
                  <p className="cf-kpi-lbl">Menor saldo</p>
                  <p className="cf-kpi-val">{minPoint ? formatBRL(minPoint.projectedBalance) : '—'}</p>
                  <p className="cf-kpi-sub">
                    {minPoint ? `em ${monthAbbr(minPoint.month)}` : '—'}
                  </p>
                </div>
                <div className="cf-kpi">
                  <p className="cf-kpi-lbl">Maior queda</p>
                  <p className="cf-kpi-val">
                    {drop.index >= 0 ? `−${formatBRL(Math.abs(drop.value))}` : '—'}
                  </p>
                  <p className="cf-kpi-sub">
                    {drop.index >= 0 ? `em ${monthAbbr(slice[drop.index].month)}` : 'sem quedas no período'}
                  </p>
                </div>
                <div className="cf-kpi">
                  <p className="cf-kpi-lbl">Média por mês</p>
                  <p className="cf-kpi-val">{fmtSigned(Math.round(avgMonthly * 100) / 100)}</p>
                  <p className="cf-kpi-sub">de saldo projetado</p>
                </div>
              </div>

              {alertMonth && (
                <div className="card cf-alert" role="alert">
                  <span className="cf-alert-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10.9 4.6 2.9 18a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.1 4.6a1.4 1.4 0 0 0-2.2 0Z" />
                      <path d="M12 9.5v4.2" />
                      <path d="M12 17.2v.2" />
                    </svg>
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontWeight: 700, fontSize: '15.5px' }}>
                      Ponto mais apertado · {monthLabelLong(alertMonth.month)}
                    </p>
                    <p style={{ fontSize: '13.5px', color: 'var(--ink-72)', marginTop: 3, lineHeight: 1.5 }}>
                      O mês começa negativo: o comprometido de{' '}
                      <strong style={{ color: '#fff' }}>{formatBRL(alertMonth.committed)}</strong> supera a
                      receita prevista de{' '}
                      <strong style={{ color: '#fff' }}>{formatBRL(alertMonth.expectedRevenue)}</strong>. O saldo
                      projetado fica em{' '}
                      <strong style={{ color: '#fff' }}>{formatBRL(alertMonth.projectedBalance)}</strong>.
                    </p>
                  </div>
                </div>
              )}

              <div className="sec-head">
                <h3>Mês a mês</h3>
              </div>
              <div className="card" style={{ padding: '6px 18px' }}>
                <div className="cf-row">
                  <div className="grow">
                    <p className="t1">{monthLabelLong(month)}</p>
                    <p className="t2">Saldo real de hoje</p>
                  </div>
                  <div>
                    <p className="cf-row-lbl">Saldo real</p>
                    <p className="cf-row-bal">{formatBRL(realBalance)}</p>
                  </div>
                </div>
                {rows.map((p, j) => {
                  const prev = future[j].projectedBalance;
                  const delta = p.projectedBalance - prev;
                  return (
                    <div key={p.month} className="cf-row">
                      <div className="grow">
                        <p className="t1">{monthLabelLong(p.month)}</p>
                        <p className="t2">
                          Entra <span>{formatBRL(p.expectedRevenue)}</span> · Sai{' '}
                          <span>{formatBRL(p.committed)}</span>
                          {p.startsNegative && (
                            <span style={{ color: '#ff9a8a', fontWeight: 700 }}> · começa negativo</span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="cf-row-lbl">Saldo projetado</p>
                        <p className="cf-row-bal">{formatBRL(p.projectedBalance)}</p>
                        <p
                          className="cf-row-delta"
                          style={{ color: delta >= 0 ? 'var(--green-soft)' : '#ff9a8a' }}
                        >
                          {fmtSigned(Math.round(delta * 100) / 100)}
                          <span className="cf-row-delta-lbl"> no mês</span>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', lineHeight: 1.55, marginTop: 10 }}>
                Mês atual e próximos 12 meses · “Sai” é o compromisso do mês de consumo: Total
                despesas até o momento + parcelas do ciclo a lançar (cartão pelo ciclo que vence no
                mês seguinte, conta/manuais e fixas) — o mesmo do Comprometido de Parcelas. Na Home,
                o Total despesas é só até o momento, sem as parcelas a lançar.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
