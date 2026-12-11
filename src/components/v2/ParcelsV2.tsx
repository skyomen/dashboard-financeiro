'use client';

/**
 * Parcelas da versão 2 — Fase 4 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-parcelas
 * + #sheet-parc-filters): total comprometido no mês, restante total /
 * compras ativas / parcelas restantes, filtro de cartão em bottom sheet
 * (nunca pills espalhados), gráfico mensal das parcelas, tabela de
 * parcelamentos, "Comprometido · próximos 6 meses" (parcelas + fixas
 * empilhadas) e a seção de contas fixas e recorrentes (com o editor em
 * sheet — o mesmo de Contas fixas).
 *
 * Zero dados fictícios: tudo vem de GET /api/dashboard (installments[],
 * com current/total/remainingAmount/startMonth/endMonth/chargeDay, e
 * fixedBills) + GET /api/fixed-bills (fixas + recorrentes). Sem parcelas,
 * estados vazios honestos.
 *
 * Definições (modelo de cobrança, src/lib/billing.ts):
 * - `left = total − current` (parcelas que ainda faltam depois da deste mês);
 *   `remainingAmount` da API já é `left × monthlyAmount`.
 * - "Total comprometido no mês" = soma das parcelas mensais listadas
 *   (acompanha o filtro de cartão); "restam" = soma de remainingAmount.
 * - Série mensal: no mês k (0 = mês de referência) entram as parcelas com
 *   `left >= k` — a que está na última parcela só aparece no mês atual.
 * - "Comprometido 6 meses" (item 9 da finalização, 2026-12-10): o
 *   committed TOTAL da projeção — `projection[].committed` somado nos
 *   6 meses a partir do mês de referência — a mesma fonte e a mesma
 *   definição do Fluxo de Caixa. Desde a §8.11 o committed é a base
 *   de COMPROMISSO: Total despesas até o momento + parcelas do ciclo
 *   a lançar (é aqui e no Fluxo que as parcelas futuras aparecem; o
 *   hero da Home é só até o momento).
 */
import { useEffect, useMemo, useState } from 'react';
import { addMonths, formatBRL, monthLabel } from '@/lib/month';
import { futureProjection, monthAbbr } from '@/lib/v2/analysis';
import type { Card, FixedBill, Installment } from '@/lib/types';
import type { DashboardResponse, FixedBillsResponse } from '@/lib/v2/api';
import FixedBillSheet from './FixedBillSheet';
import { IconClose } from './icons';
import { Scrim, Sheet } from './Sheet';

export interface ParcelsV2Props {
  open: boolean;
  onClose: () => void;
  month: string;
  data: DashboardResponse | null;
  bills: FixedBillsResponse;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

type SortKey = 'end' | 'value' | 'card';

/** Parcelas que ainda faltam depois da parcela do mês de referência. */
function leftOf(inst: Installment): number {
  return Math.max(0, inst.total - inst.current);
}

/** Série mensal das parcelas (todas): mês k soma quem tem left >= k. */
function parcSeriesAll(installments: Installment[]): number[] {
  const maxLeft = installments.reduce((m, i) => Math.max(m, leftOf(i)), 0);
  const out: number[] = [];
  for (let k = 0; k <= maxLeft; k++) {
    let s = 0;
    for (const inst of installments) if (leftOf(inst) >= k) s += inst.monthlyAmount;
    out.push(Math.round(s * 100) / 100);
  }
  return out;
}

/* monthAbbr vive em src/lib/v2/analysis.ts (única definição; "dez/26").
   A cópia local que havia aqui usava o 2º campo da chave ("12") e
   `slice(2)` devolvia "" — os rótulos saíam "dez/" sem o ano. */

const BLUE = '#6ea8ff';
const GREEN = '#2ee6a8';

/** Gráfico de barras simples (projeção mensal das parcelas). */
function ParcelsChart({ series, month }: { series: number[]; month: string }) {
  const max = Math.max(1, ...series);
  const base = 118;
  const top = 16;
  const n = series.length;
  const slot = 340 / n;
  const bw = Math.min(26, slot - 11);
  return (
    <svg viewBox="0 0 340 150" style={{ width: '100%', marginTop: 10 }} role="img" aria-label="Gráfico da projeção mensal de todas as parcelas">
      {series.map((v, i) => {
        const h = Math.max(3, (v / max) * (base - top));
        const x = slot * i + (slot - bw) / 2;
        const y = base - h;
        return (
          <g key={i}>
            <rect x={x} y={y} width={bw} height={h} rx={5} fill={i === 0 ? GREEN : BLUE} />
            <text x={slot * i + slot / 2} y={y - 5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#fff">
              {Math.round(v).toLocaleString('pt-BR')}
            </text>
            <text x={slot * i + slot / 2} y={base + 16} textAnchor="middle" fontSize={9.5} fill="rgba(255,255,255,.55)">
              {monthAbbr(addMonths(month, i))}
            </text>
          </g>
        );
      })}
      <line x1={0} x2={340} y1={base} y2={base} stroke="rgba(255,255,255,.15)" />
    </svg>
  );
}

/** Gráfico do comprometido total da projeção — próximos 6 meses.
 * Uma barra por mês com o `committed` da projeção (mesma fonte do Fluxo
 * de Caixa): faturas dos cartões + contas fixas. Sem decompor em
 * parcelas/fixas — o committed inclui também os demais gastos da
 * fatura, então a decomposição antiga não somava o total. */
function CommitChart({ committed, month }: { committed: number[]; month: string }) {
  const max = Math.max(1, ...committed);
  const base = 118;
  const top = 18;
  const slot = 340 / 6;
  const bw = 36;
  return (
    <svg viewBox="0 0 340 150" style={{ width: '100%', marginTop: 10 }} role="img" aria-label="Gráfico do comprometido total nos próximos 6 meses, igual ao do Fluxo de Caixa">
      {committed.map((total, i) => {
        const h = Math.max(3, (total / max) * (base - top));
        const x = slot * i + (slot - bw) / 2;
        return (
          <g key={i}>
            <rect x={x} y={base - h} width={bw} height={h} rx={5} fill={i === 0 ? GREEN : BLUE} />
            <text x={x + bw / 2} y={base - h - 6} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#fff">
              {Math.round(total).toLocaleString('pt-BR')}
            </text>
            <text x={x + bw / 2} y={base + 16} textAnchor="middle" fontSize={9.5} fill="rgba(255,255,255,.55)">
              {monthAbbr(addMonths(month, i))}
            </text>
          </g>
        );
      })}
      <line x1={0} x2={340} y1={base} y2={base} stroke="rgba(255,255,255,.15)" />
    </svg>
  );
}

export default function ParcelsV2(props: ParcelsV2Props) {
  const { open, onClose, month, data, bills, onRefresh, onToast } = props;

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

  const [cardFilter, setCardFilter] = useState('');
  const [sort, setSort] = useState<SortKey>('end');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editor, setEditor] = useState<{ bill: FixedBill | null } | null>(null);

  // Fechar os sheets ao fechar o overlay.
  useEffect(() => {
    if (!open) {
      setFiltersOpen(false);
      setEditor(null);
    }
  }, [open ]);

  const installments = useMemo(() => data?.installments ?? [], [data]);
  const cards = useMemo(() => data?.cards ?? [], [data]);

  const dueDayByCard = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cards) map.set(c.id, c.dueDay);
    return map;
  }, [cards]);

  const rows = useMemo(() => {
    const list = cardFilter ? installments.filter((i) => i.cardId === cardFilter) : [...installments];
    list.sort((a, b) => {
      if (sort === 'value') return b.monthlyAmount - a.monthlyAmount;
      if (sort === 'card') return a.cardName.localeCompare(b.cardName, 'pt-BR') || leftOf(a) - leftOf(b);
      return leftOf(a) - leftOf(b) || b.monthlyAmount - a.monthlyAmount;
    });
    return list;
  }, [installments, cardFilter, sort]);

  const monthTotal = rows.reduce((a, i) => a + i.monthlyAmount, 0);
  const allMonthly = installments.reduce((a, i) => a + i.monthlyAmount, 0);
  const remainingTotal = rows.reduce((a, i) => a + i.remainingAmount, 0);
  const leftTotal = rows.reduce((a, i) => a + leftOf(i), 0);

  const series = useMemo(() => parcSeriesAll(installments), [installments]);

  /* ── Contas fixas: só as fora do cartão somam (as do cartão já estão
     dentro da fatura). Mesmo critério de summary.totalFixed e da v1. ── */
  const fixedBills = bills.fixed;
  const recurringOnly = bills.recurringOnly;
  // Fonte única (§8.14): sem summary, zero honesto — nunca recalcular
  // da lista (dobraria fixa já lançada e contaria fixa sem cartão).
  const fixedMonthly = data?.summary?.totalFixed ?? 0;
  const cardPaidFixed = fixedBills.filter((b) => b.paymentMethod === 'cartao');
  /* ── "Comprometido · próximos 6 meses": o committed TOTAL da projeção
     (item 9 da finalização) — a mesma fonte e a mesma definição do Fluxo
     de Caixa. `futureProjection` devolve a projeção a partir do mês de
     referência (o Fluxo de Caixa usa a mesma função); somar os 6
     primeiros `committed` é somar as mesmas saídas que o Fluxo de
     Caixa mostra nesses meses. Nada é recalculado aqui: se a projeção
     não veio (sem dados), o total é 0, honesto. ── */
  const commitMonths = useMemo(() => futureProjection(data?.projection ?? [], month).slice(0, 6), [data, month]);
  const commit6Total = Math.round(commitMonths.reduce((a, p) => a + p.committed, 0) * 100) / 100;

  const cardOptions = useMemo(() => {
    return cards
      .map((c) => {
        const list = installments.filter((i) => i.cardId === c.id);
        return {
          card: c,
          count: list.length,
          monthly: list.reduce((a, i) => a + i.monthlyAmount, 0),
        };
      })
      .filter((o) => o.count > 0);
  }, [cards, installments]);

  const filterCount = (cardFilter ? 1 : 0) + (sort !== 'end' ? 1 : 0);
  const filterName = cardFilter
    ? (cards.find((c) => c.id === cardFilter)?.name.split(' ·')[0] ?? 'Cartão')
    : 'Todos os cartões';
  const sortLabels: Record<SortKey, string> = {
    end: 'terminando antes',
    value: 'maior valor',
    card: 'por cartão',
  };

  if (!visible) return null;

  function billDetail(b: FixedBill): string {
    if (b.paymentMethod === 'cartao') {
      const card = cards.find((c) => c.id === b.cardId);
      return card ? `Cartão · ${card.name}` : 'Cartão não escolhido — confira';
    }
    return b.detail || '';
  }

  return (
    <div className={`overlay ov-parcels open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}>
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
        <div className="topbar">
          <span className="tb-blur tb-l3" />
          <span className="tb-blur tb-l4" />
          <span className="tb-blur tb-l5" />
          <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar Parcelas">
            <IconClose />
          </button>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Parcelas</p>
        </div>

        <div className="scroll no-nav">
          <div style={{ textAlign: 'center', padding: '6px 0 2px' }}>
            <p className="kicker">Total comprometido no mês · {monthLabel(month).toLowerCase()}</p>
            <p style={{ fontSize: 43, fontWeight: 800, letterSpacing: '-.025em', lineHeight: 1.15 }}>
              {formatBRL(monthTotal)}
            </p>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-72)', marginTop: 2 }}>
              {rows.length} {rows.length === 1 ? 'compra parcelada' : 'compras parceladas'} · restam{' '}
              {formatBRL(remainingTotal)} nas próximas faturas
            </p>
          </div>

          <div className="card" style={{ marginTop: 14, display: 'flex', gap: 8, textAlign: 'center', padding: '15px 12px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 12, color: 'var(--ink-55)', fontWeight: 600 }}>Restante total</p>
              <p style={{ fontWeight: 800, fontSize: '16.5px', marginTop: 3 }}>{formatBRL(remainingTotal)}</p>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 12, color: 'var(--ink-55)', fontWeight: 600 }}>Compras ativas</p>
              <p style={{ fontWeight: 800, fontSize: '16.5px', marginTop: 3 }}>{rows.length}</p>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 12, color: 'var(--ink-55)', fontWeight: 600 }}>Parcelas restantes</p>
              <p style={{ fontWeight: 800, fontSize: '16.5px', marginTop: 3 }}>{leftTotal}</p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
            <button type="button" className="ghost-pill" style={{ justifyContent: 'center' }} onClick={() => setFiltersOpen(true)}>
              Filtros
              {filterCount > 0 && <span className="count-badge">{filterCount}</span>}
            </button>
            <span style={{ fontSize: 13, color: 'var(--ink-55)' }}>
              {filterCount > 0
                ? `${filterName}${sort !== 'end' ? ` · ${sortLabels[sort]}` : ''}`
                : 'Todos os cartões'}
            </span>
          </div>

          <div className="sec-head">
            <h3>Projeção mensal</h3>
          </div>
          <div className="card">
            <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
              Parcelas de todos os cartões, mês a mês, até a última terminar — o valor cai conforme os
              parcelamentos acabam.
            </p>
            {installments.length === 0 ? (
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', padding: '14px 0 4px' }}>
                Nenhuma parcela em aberto. Parcelas de compras no cartão aparecem aqui quando a conexão
                com o banco sincronizar — ou cadastre lançamentos parcelados em Movimentações.
              </p>
            ) : (
              <ParcelsChart series={series} month={month} />
            )}
          </div>

          <div className="sec-head">
            <h3>Parcelamentos</h3>
          </div>
          <div className="card" style={{ padding: '6px 18px' }}>
            {rows.length === 0 ? (
              <p style={{ padding: '16px 2px', color: 'var(--ink-55)', fontSize: '14.5px' }}>
                Nenhuma parcela aberta{cardFilter ? ' neste cartão' : ' neste mês'}.
              </p>
            ) : (
              rows.map((inst) => {
                const left = leftOf(inst);
                const done = inst.total ? Math.round(((inst.total - left) / inst.total) * 100) : 0;
                const dueDay = dueDayByCard.get(inst.cardId) ?? inst.chargeDay;
                return (
                  <div key={inst.id} className="minirow" style={{ alignItems: 'flex-start' }}>
                    <div className="grow">
                      <p className="t1">
                        {inst.name}{' '}
                        <span style={{ color: 'var(--ink-55)', fontWeight: 600, fontSize: 13 }}>
                          {inst.current}/{inst.total}
                        </span>
                        {left === 0 && <span className="parc-badge parc-badge--fixed"> ÚLTIMA</span>}
                      </p>
                      <p className="t2">
                        {inst.cardName} · vence dia {dueDay} ·{' '}
                        {left === 0
                          ? 'última parcela neste ciclo'
                          : `restam ${left} de ${formatBRL(inst.monthlyAmount)}`}
                      </p>
                      <div className="parc-prog">
                        <i style={{ width: `${done}%` }} />
                      </div>
                    </div>
                    <p style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{formatBRL(inst.monthlyAmount)}</p>
                  </div>
                );
              })
            )}
          </div>

          <div className="sec-head">
            <h3>Comprometido · próximos 6 meses</h3>
          </div>
          <div className="card">
            <p style={{ fontSize: '14px', color: 'var(--ink-55)', fontWeight: 600 }}>
              Total nos próximos 6 meses
            </p>
            <p style={{ fontSize: 24, fontWeight: 800, marginTop: 3 }}>{formatBRL(commit6Total)}</p>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-72)', marginTop: 8, lineHeight: 1.5 }}>
              O mesmo comprometido do Fluxo de Caixa: em cada mês, o Total despesas até o momento
              mais as parcelas do ciclo a lançar (ciclo do cartão que vence no mês seguinte,
              conta/manuais e contas fixas). Na Home, o Total despesas é só até o momento.
            </p>
            {commitMonths.some((p) => p.committed > 0) ? (
              <CommitChart committed={commitMonths.map((p) => p.committed)} month={month} />
            ) : (
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', padding: '14px 0 4px' }}>
                Nada comprometido nos próximos 6 meses.
              </p>
            )}
            <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', marginTop: 4 }}>
              Soma do comprometido da projeção nos 6 meses a partir de{' '}
              {monthLabel(month).toLowerCase()} — o mesmo número que o Fluxo de Caixa mostra como saída
              nesses meses.
            </p>
          </div>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', lineHeight: 1.55, marginTop: 14 }}>
            Cada parcela entra na fatura do ciclo do seu cartão quando é lançada, pelo dia de
            fechamento; até lá, ela aparece aqui e no comprometido acima. O total do mês acima é
            pelo mês-calendário da parcela; o total restante é o que ainda vai cair nas próximas
            faturas.
          </p>

          <div className="sec-head">
            <h3>Contas fixas e recorrentes</h3>
            <button type="button" onClick={() => setEditor({ bill: null })}>
              + Adicionar
            </button>
          </div>
          <div className="card">
            <p style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>Total recorrente por mês</p>
            <p style={{ fontSize: 24, fontWeight: 800, marginTop: 3 }}>{formatBRL(fixedMonthly)}</p>
            <p style={{ fontSize: 13, color: 'var(--ink-55)', marginTop: 4 }}>
              Toque em uma conta para editar ou excluir.
            </p>
            {cardPaidFixed.length > 0 && (
              <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', marginTop: 6, lineHeight: 1.5 }}>
                Contas marcadas como “Na fatura” são pagas dentro da fatura do cartão e não somam neste
                total, para não contar duas vezes.
              </p>
            )}
          </div>
          <div className="card" style={{ padding: '6px 18px', marginTop: 14 }}>
            {fixedBills.length === 0 && recurringOnly.length === 0 ? (
              <p style={{ padding: '16px 2px', color: 'var(--ink-55)', fontSize: '14.5px' }}>
                Nenhuma conta fixa cadastrada. Toque em “+ Adicionar” para criar a primeira.
              </p>
            ) : (
              [...fixedBills, ...recurringOnly].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className="minirow parc-bill-row"
                  onClick={() => setEditor({ bill: b })}
                >
                  <span className="grow">
                    <span className="t1" style={{ display: 'block' }}>
                      {b.name}{' '}
                      <span className={`parc-badge${b.isFixed ? ' parc-badge--fixed' : ' parc-badge--recor'}`}>
                        {b.isFixed ? 'FIXA' : 'RECORRENTE'}
                      </span>
                      {b.paymentMethod === 'cartao' && b.cardId && (
                        <span className="parc-badge parc-badge--invoice"> Na fatura</span>
                      )}
                      {b.paymentMethod === 'cartao' && !b.cardId && (
                        <span className="parc-badge"> Sem cartão</span>
                      )}
                    </span>
                    <span className="t2" style={{ display: 'block' }}>
                      Todo dia {b.day}
                      {billDetail(b) ? ` · ${billDetail(b)}` : ''}
                      {b.endMonth ? ` · até ${monthLabel(b.endMonth, true).toLowerCase()}` : ''}
                    </span>
                  </span>
                  <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{formatBRL(b.amount)}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ── Filtros (sheet): só cartão + ordenação ── */}
      <Scrim open={filtersOpen} onClick={() => setFiltersOpen(false)} />
      <Sheet open={filtersOpen} keepMounted ariaLabel="Filtros das parcelas">
        <div className="grab" />
        <h3>Filtros</h3>
        <p className="sub">
          {filterCount > 0
            ? `Filtro ativo: ${filterName}${sort !== 'end' ? ` · ordenado por ${sortLabels[sort]}` : ''}.`
            : 'Mostrando parcelas de todos os cartões.'}
        </p>
        <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-55)', marginBottom: 2 }}>Cartão</p>
        <div>
          {[{ id: '', name: 'Todos os cartões', count: installments.length, monthly: allMonthly }, ...cardOptions.map((o) => ({ id: o.card.id, name: o.card.name.split(' ·')[0], count: o.count, monthly: o.monthly }))].map(
            (opt) => (
              <button
                key={opt.id || 'all'}
                type="button"
                className="sheet-row"
                onClick={() => setCardFilter(opt.id)}
              >
                <span className="grow">
                  <span className="t1">{opt.name}</span>
                  <br />
                  <span className="t2">
                    {opt.count} {opt.count === 1 ? 'compra' : 'compras'} · {formatBRL(opt.monthly)}/mês
                  </span>
                </span>
                {cardFilter === opt.id && (
                  <span style={{ color: 'var(--green)', fontWeight: 800, fontSize: 20, flex: 'none' }}>✓</span>
                )}
              </button>
            ),
          )}
        </div>
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="parc-sort">Ordenar por</label>
          <select id="parc-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="end">Terminando antes</option>
            <option value="value">Maior valor</option>
            <option value="card">Por cartão</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="cta ghosty"
            style={{ flex: 1 }}
            onClick={() => {
              setCardFilter('');
              setSort('end');
            }}
          >
            Limpar filtros
          </button>
          <button type="button" className="cta" style={{ flex: 1.4 }} onClick={() => setFiltersOpen(false)}>
            Ver resultados
          </button>
        </div>
      </Sheet>

      {/* ── Editor de conta fixa/recorrente ── */}
      <FixedBillSheet
        state={editor}
        cards={cards}
        month={month}
        onClose={() => setEditor(null)}
        onSaved={onRefresh}
        onToast={onToast}
      />
    </div>
  );
}
