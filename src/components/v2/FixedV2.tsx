'use client';

/**
 * Contas fixas da versão 2 — Fase 4 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-fixed):
 * total recorrente do mês, lista de fixas e recorrentes (toque abre o
 * editor em sheet — o mesmo de Parcelas), selo "Na fatura" nas pagas no
 * cartão, seção de recorrentes sem valor fixo e o cartão de cobranças
 * recorrentes detectadas (sugestões reais da detecção de padrão).
 *
 * Zero dados fictícios: GET /api/fixed-bills?month= (fixas + recorrentes)
 * e GET /api/dashboard (receita/dia da receita/cobertura, para a linha
 * abaixo do total). Contas pagas no cartão não somam no total — já estão
 * dentro da fatura do cartão (mesmo critério da v1 e da projeção).
 */
import { useEffect, useState } from 'react';
import { formatBRL, monthLabel } from '@/lib/month';
import type { Card, FixedBill, RecurrenceSuggestion } from '@/lib/types';
import type { DashboardResponse, FixedBillsResponse } from '@/lib/v2/api';
import FixedBillSheet from './FixedBillSheet';
import { IconArrowLeft } from './icons';

export interface FixedV2Props {
  open: boolean;
  onClose: () => void;
  month: string;
  data: DashboardResponse | null;
  bills: FixedBillsResponse;
  suggestions: RecurrenceSuggestion[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  /** Vai para a aba Movimentações (onde as sugestões são revisadas). */
  onGoToMoves: () => void;
}

export default function FixedV2(props: FixedV2Props) {
  const { open, onClose, month, data, bills, suggestions, onRefresh, onToast, onGoToMoves } = props;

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

  const [editor, setEditor] = useState<{ bill: FixedBill | null } | null>(null);

  useEffect(() => {
    if (!open) setEditor(null);
  }, [open ]);

  const cards: Card[] = data?.cards ?? [];
  const fixedBills = bills.fixed;
  const recurringOnly = bills.recurringOnly;
  // Fonte única (§8.14): sem summary, zero honesto — nunca recalcular
  // da lista (dobraria fixa já lançada e contaria fixa sem cartão).
  const fixedMonthly = data?.summary?.totalFixed ?? 0;
  const cardPaidCount = fixedBills.filter((b) => b.paymentMethod === 'cartao').length;

  const revenue = data?.summary.revenue ?? 0;
  const incomeDay = data?.summary.incomeDay ?? 5;
  const timelineCovers = data?.summary.timelineCovers ?? false;

  if (!visible) return null;

  function billDetail(b: FixedBill): string {
    if (b.paymentMethod === 'cartao') {
      const card = cards.find((c) => c.id === b.cardId);
      return card ? `Cartão · ${card.name}` : 'Cartão não escolhido — confira';
    }
    return b.detail || '';
  }

  function billRow(b: FixedBill) {
    return (
      <button key={b.id} type="button" className="minirow parc-bill-row" onClick={() => setEditor({ bill: b })}>
        <span className="grow">
          <span className="t1" style={{ display: 'block' }}>
            {b.name}{' '}
            <span className={`parc-badge${b.isFixed ? ' parc-badge--fixed' : ' parc-badge--recor'}`}>
              {b.isFixed ? 'FIXA' : 'RECORRENTE'}
            </span>
            {b.paymentMethod === 'cartao' && b.cardId && <span className="parc-badge parc-badge--invoice"> Na fatura</span>}
        {b.paymentMethod === 'cartao' && !b.cardId && <span className="parc-badge"> Sem cartão</span>}
          </span>
          <span className="t2" style={{ display: 'block' }}>
            Todo dia {b.day}
            {billDetail(b) ? ` · ${billDetail(b)}` : ''}
            {b.endMonth ? ` · até ${monthLabel(b.endMonth, true).toLowerCase()}` : ''}
          </span>
        </span>
        <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{formatBRL(b.amount)}</span>
      </button>
    );
  }

  return (
    <div className={`overlay ov-fixed open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}>
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
        <div className="topbar">
          <span className="tb-blur tb-l3" />
          <span className="tb-blur tb-l4" />
          <span className="tb-blur tb-l5" />
          <button type="button" className="close-btn" onClick={onClose} aria-label="Voltar">
            <IconArrowLeft />
          </button>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Contas fixas</p>
          <span style={{ flex: 1 }} />
          <button type="button" className="ghost-pill" onClick={() => setEditor({ bill: null })}>
            + Adicionar
          </button>
        </div>

        <div className="scroll no-nav">
          <div className="card" style={{ marginTop: 8 }}>
            <p style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>Total recorrente por mês</p>
            <p style={{ fontSize: 29, fontWeight: 800, marginTop: 4 }} className="fixed-total">
              {formatBRL(fixedMonthly)}
            </p>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 4, lineHeight: 1.5 }}>
              {revenue > 0
                ? `A receita do dia ${incomeDay} (${formatBRL(revenue)}) ${
                    timelineCovers
                      ? 'cobre as contas fixas e as faturas do mês.'
                      : 'não cobre tudo que vence neste mês.'
                  }`
                : 'Sem receita registrada neste mês — cadastre entradas em Movimentações.'}
            </p>
            {cardPaidCount > 0 && (
              <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', marginTop: 6, lineHeight: 1.5 }}>
                {cardPaidCount} {cardPaidCount === 1 ? 'conta' : 'contas'} marcada{cardPaidCount === 1 ? '' : 's'}{' '}
                como “Na fatura” {cardPaidCount === 1 ? 'é paga' : 'são pagas'} dentro da fatura do cartão e
                não {cardPaidCount === 1 ? 'soma' : 'somam'} neste total, para não contar duas vezes.
              </p>
            )}
          </div>

          <div className="card" style={{ padding: '6px 18px', marginTop: 14 }}>
            {fixedBills.length === 0 ? (
              <p style={{ padding: '16px 2px', color: 'var(--ink-55)', fontSize: '14.5px' }}>
                Nenhuma conta fixa cadastrada. Toque em “+ Adicionar” para criar a primeira.
              </p>
            ) : (
              fixedBills.map((b) => billRow(b))
            )}
          </div>

          {recurringOnly.length > 0 && (
            <>
              <div className="sec-head">
                <h3>Recorrentes sem valor fixo</h3>
              </div>
              <div className="card">
                <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', lineHeight: 1.5, marginBottom: 6 }}>
                  Cobranças que se repetem todo mês, mas não são uma obrigação fixa — por isso não entram no
                  total de contas fixas. Toque em uma para marcá-la como fixa.
                </p>
                <div style={{ padding: '0 0' }}>{recurringOnly.map((b) => billRow(b))}</div>
              </div>
            </>
          )}

          {suggestions.length > 0 && (
            <div className="card" style={{ marginTop: 14, borderColor: 'rgba(110,168,255,.4)' }}>
              <p style={{ fontWeight: 700, fontSize: 16 }}>
                {suggestions.length} {suggestions.length === 1 ? 'cobrança recorrente detectada' : 'cobranças recorrentes detectadas'}
              </p>
              <p style={{ fontSize: 14, color: 'var(--ink-72)', marginTop: 4, lineHeight: 1.5 }}>
                Identificamos padrões mensais no extrato importado. Revise e marque como recorrentes para
                entrarem na projeção.
              </p>
              <button
                type="button"
                className="cta ghosty"
                style={{ marginTop: 12 }}
                onClick={() => {
                  onClose();
                  onGoToMoves();
                }}
              >
                Revisar sugestões
              </button>
            </div>
          )}
        </div>
      </div>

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
