'use client';

/**
 * Busca da versão 2 — Fase 6 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-search):
 * overlay full-screen translúcido sobre a Home, campo de busca no topo,
 * atalhos (Cartões, Parcelas, Contas fixas, Projeção) e os lançamentos
 * do mês selecionado que batem com a busca.
 *
 * Busca por nome, categoria, cartão/conta ou valor — a mesma regra de
 * Movimentações (Fase 2): texto casa com descrição + categoria + origem;
 * dígitos casam com o valor em centavos ou formatado. ATIVOS e ações
 * foram removidos: a busca cobre só os lançamentos do mês (transações),
 * nunca investimentos.
 *
 * Zero dados fictícios: tudo vem de GET /api/transactions do mês
 * selecionado (já carregado pelo shell); mês sem lançamentos mostra o
 * estado vazio honesto.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBRL, monthLabel, monthShort } from '@/lib/month';
import type { Card, Transaction } from '@/lib/types';
import { IconClose, IconSearch } from './icons';
import { isCardPaymentCredit, isInvoicePaymentDebit, nonExpenseLabel } from '@/lib/categories';

export interface SearchV2Props {
  open: boolean;
  onClose: () => void;
  month: string;
  transactions: Transaction[];
  cards: Card[];
  onOpenCards: () => void;
  onOpenParcels: () => void;
  onOpenFixed: () => void;
  onOpenCashFlow: () => void;
}

function sourceLabelOf(
  tx: Transaction,
  cardsById: Map<string, Card>,
): string {
  if (tx.cardId) return cardsById.get(tx.cardId)?.name ?? 'Cartão';
  if (tx.accountLabel) return tx.accountLabel;
  return tx.channel === 'pix' ? 'Pix' : tx.channel === 'boleto' ? 'Boleto' : 'Conta';
}

function dateBR(iso: string): string {
  const [, m, d] = iso.split('-');
  if (!m || !d) return iso;
  return `${Number(d)} de ${monthShort(`2026-${m}`).toLowerCase()}`;
}

function initials(desc: string): string {
  const words = desc.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Mesma regra de busca de Movimentações (Fase 2). */
function matches(tx: Transaction, q: string, sourceLabel: string): boolean {
  if (!q) return true;
  const hay = `${tx.description} ${tx.category} ${sourceLabel}`.toLowerCase();
  if (hay.includes(q)) return true;
  const digits = q.replace(/[^\d]/g, '');
  if (!digits) return false;
  const cents = String(Math.round(tx.amount * 100));
  const formatted = formatBRL(tx.amount).replace(/[^\d]/g, '');
  return cents.includes(digits) || formatted.includes(digits);
}

export default function SearchV2(props: SearchV2Props) {
  const {
    open,
    onClose,
    month,
    transactions,
    cards,
    onOpenCards,
    onOpenParcels,
    onOpenFixed,
    onOpenCashFlow,
  } = props;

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

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (open) {
      setQuery('');
      // §8.9 tarefa 3 (zoom): focar SÓ depois que o overlay assenta.
      // O painel entra com transform scale(.07→1) em 0,58s a partir de
      // ~40ms; focar aos 380ms (valor antigo) era uma corrida com a
      // animação — num aparelho ocupado a escala ainda estava <1, o
      // tamanho efetivo do campo caía abaixo de 16px e o iOS Safari
      // dava zoom na página inteira, que não voltava ao fechar o
      // teclado. 700ms = 40ms de atraso + 580ms de transition + folga.
      const t = window.setTimeout(() => inputRef.current?.focus(), 700);
      return () => window.clearTimeout(t);
    }
    // Fechar com o teclado aberto: desfocar ANTES de desmontar. Campo
    // focado removido do DOM deixa o Safari com zoom/scroll presos.
    inputRef.current?.blur();
  }, [open ]);

  const cardsById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...transactions]
      .filter((tx) => matches(tx, q, sourceLabelOf(tx, cardsById)))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }, [transactions, query, cardsById]);

  // §8.14: nunca entradas+saídas em absoluto. Saídas = despesas que
  // somam dos resultados (estorno abate); entradas = receita de conta.
  const totals = useMemo(() => {
    const cardNames = cards.flatMap((c) => [c.name, c.bankName ?? '']);
    let out = 0;
    let tin = 0;
    for (const tx of results) {
      const nonSoma =
        (cards.length > 0 && isInvoicePaymentDebit(tx, cardNames)) ||
        isCardPaymentCredit(tx) ||
        nonExpenseLabel(tx) !== null;
      if (nonSoma) continue;
      if (tx.type === 'DEBIT') out += tx.amount;
      else if (tx.cardId) out -= tx.amount;
      else tin += tx.amount;
    }
    return { out: Math.round(out * 100) / 100, in: Math.round(tin * 100) / 100 };
  }, [results, cards]);

  if (!visible) return null;

  const monthName = monthLabel(month).toLowerCase();

  return (
    <section
      className={`overlay ov-home open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}
      aria-label="Buscar"
      aria-hidden={!open}
    >
      <div className="ov-bg" aria-hidden="true" />
      <div className="ov-panel">
        <div className="topbar" style={{ gap: 10 }}>
          <div className="search-pill" style={{ color: '#fff', flex: 1 }}>
            <IconSearch />
            <input
              ref={inputRef}
              className="search-input"
              value={query}
              placeholder="Pesquisar lançamentos, cartões, valores…"
              aria-label="Pesquisar lançamentos"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar busca">
            <IconClose />
          </button>
        </div>

        <div className="scroll no-nav">
          <div className="chips">
            <button
              type="button"
              className="chip"
              onClick={() => {
                onClose();
                onOpenCards();
              }}
            >
              Cartão de crédito
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => {
                onClose();
                onOpenParcels();
              }}
            >
              Parcelas
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => {
                onClose();
                onOpenFixed();
              }}
            >
              Contas fixas
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => {
                onClose();
                onOpenCashFlow();
              }}
            >
              Projeção
            </button>
          </div>

          <div id="search-results">
            {transactions.length === 0 ? (
              <p className="mv-empty">Nenhum lançamento em {monthName}.</p>
            ) : results.length === 0 ? (
              <p className="mv-empty">
                Nada em {monthName} para “{query.trim()}”.
              </p>
            ) : (
              <>
                <div className="sec-head">
                  <h3>Lançamentos</h3>
                </div>
                <p style={{ fontSize: 13, color: 'var(--ink-55)', margin: '-4px 2px 8px' }}>
                  {results.length} resultado(s) em {monthName} · saídas que somam{' '}
                  {formatBRL(totals.out)} · entradas {formatBRL(totals.in)}
                </p>
                <div className="card" style={{ padding: '6px 18px' }}>
                  {results.map((tx) => {
                    const sub = [
                      dateBR(tx.date.slice(0, 10)),
                      tx.category,
                      tx.installmentNumber && tx.totalInstallments
                        ? `${tx.installmentNumber}/${tx.totalInstallments}`
                        : null,
                      sourceLabelOf(tx, cardsById),
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <div
                        className={`tx${tx.type === 'CREDIT' ? ' tx-in' : ''}`}
                        key={tx.id}
                      >
                        <span className="tav">{initials(tx.description)}</span>
                        <span className="tbody">
                          <span className="tname" style={{ display: 'block' }}>
                            {tx.description}
                          </span>
                          <span className="tsub" style={{ display: 'block' }}>
                            {sub}
                          </span>
                        </span>
                        <strong className={`tval ${tx.type === 'CREDIT' ? 'pos' : 'neg'}`}>
                          {tx.type === 'CREDIT' ? '+' : '−'}
                          {formatBRL(tx.amount)}
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
