'use client';

/**
 * Movimentações da versão 2 — Fase 2 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #tab-moves
 * + sheet-filters + sheet-edit): Total despesas do mês no centro
 * (§8.14 — o mesmo da Home, vindo do motor; nunca entradas+saídas),
 * entradas/saídas/saldo do período, seletor de mês (mesmo mês da Home),
 * botão "Filtros" com badge, busca, lista ordenada por data de
 * lançamento, edição em sheet (card sobre a página, nunca inline).
 *
 * Conjunto do mês pelo CICLO (§8.9 + §8.11, fonte única no motor):
 * lançamento de cartão (débito e estorno) é o do ciclo consumido no
 * mês selecionado (fatura que vence no mês seguinte); receita e
 * conta/manual seguem o mês do lançamento. Débitos do ciclo −
 * estornos = fatura atual até o momento do indicador; + conta/manual
 * + fixas = Total despesas da Home, centavo a centavo. Sem texto
 * explicativo na tela (§8.10 tarefa 2): só o indicador curto.
 *
 * Zero dados fictícios: tudo vem do bootstrap (+ suggestions),
 * GET /api/dashboard (cartões) e GET /api/accounts — as pills de
 * cartão/conta são derivadas dos cartões e contas reais do usuário (e
 * dos rótulos que de fato aparecem nos lançamentos), nunca hardcoded.
 * Totais, contagens e filtros são derivados da lista do mês; mês sem
 * dados mostra estado vazio honesto.
 *
 * Edição: PATCH /api/transactions/[id] (reflete em fatura/categoria/
 * projeção, via o provedor). Marcação recorrente/fixa:
 * POST /api/transactions/flag (vira regra aprendida). Sugestões:
 * POST /api/recurrence/suggestions (confirmar como fixa/recorrente ou
 * dispensar).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { currentMonthKey, formatBRL, monthLabel, monthShort, toMonthKey } from '@/lib/month';
import type { AccountSummary, Card, MonthSummary, RecurrenceSuggestion, Transaction } from '@/lib/types';
import {
  friendlyError,
  type CategorizeResult,
  type UpdateTransactionPatch,
} from '@/lib/v2/api';
import { categoryIcon, IconAdd, IconCheck } from './icons';
import { parseBRLInput } from '@/lib/money';
import { CANONICAL_CATEGORIES, canonicalCategory, categoryOptions, isCardPaymentCredit, isInvoicePaymentDebit, nonExpenseLabel } from '@/lib/categories';
import MoneyInput from './MoneyInput';
import CategoryPicker from './CategoryPicker';
import { Scrim, Sheet } from './Sheet';
import { accountDisplayName, cardPresentation } from './cardLogos';
import { LoadingValue, SkeletonLine } from './LoadingValue';
import { isCreditCardAccount } from '@/lib/types';
import { syncStatusLabel, type SyncLabelState } from '@/lib/v2/auto-sync';

export interface MovesV2Props {
  month: string;
  onMonthChange: (m: string) => void;
  transactions: Transaction[];
  /** Resumo do mês — a decomposição alimenta o indicador de fatura. */
  summary: MonthSummary | null;
  suggestions: RecurrenceSuggestion[];
  cards: Card[];
  accounts: AccountSummary[];
  loading: boolean;
  loadError: string | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  /** Abre a MESMA sheet Adicionar da Home (estado no shell). */
  onOpenAdd: () => void;
  /** Exclui lançamento manual (otimista no shell, com rollback).
   * Resolve true = totais revalidados; false = excluído no servidor,
   * mas a revalidação falhou (totais podem estar velhos). Rejeita =
   * nada foi excluído e a lista já voltou ao que era. */
  onDeleteTransaction: (tx: Transaction) => Promise<boolean>;
  /** Edição otimista (§8.17): reflete na lista na hora, grava em
   * segundo plano no shell, rollback + toast se o servidor recusar. */
  onUpdateTransaction: (edited: Transaction, patch: UpdateTransactionPatch) => void;
  /** Marcação recorrente/fixa otimista (§8.17), idem. */
  onFlagTransaction: (
    edited: Transaction,
    flags: { isRecurring?: boolean; isFixed?: boolean },
    onRollback?: () => void,
  ) => void;
  /** Sugestão resolvida otimista (§8.17), idem. */
  onResolveSuggestion: (
    id: string,
    action: 'confirm' | 'dismiss',
    kind?: 'fixed' | 'recurring',
  ) => void;
  /** Fila de categorização (tarefa 7): pendentes de todos os meses. */
  pendingCategorization: Transaction[];
  pendingCategorizationCount: number;
  onCategorize: (tx: Transaction, category: string) => Promise<CategorizeResult>;
  /** Estado da sincronização com o banco (§8.15): o número na tela
   *  sempre diz de quando é — sincronizando, atualizado às HH:MM ou
   *  falha mostrando a última atualização. */
  syncState?: SyncLabelState;
}

/** 24 meses do strip da Home: jan/2026 – dez/2027. */
const STRIP_MONTHS: string[] = Array.from({ length: 24 }, (_, i) => toMonthKey(2026, i));

type SourceKey = string; // '' = todos · 'card:<id>' · 'account:<id>' · 'label:<rótulo>'

interface SourceOption {
  key: SourceKey;
  label: string;
  kind: 'all' | 'card' | 'account' | 'label';
  cardId?: string;
  accountId?: string;
  accountLabel?: string;
}

function dateFullBR(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function dateBR(iso: string): string {
  const [, m, d] = iso.split('-');
  const short = monthShort(`2026-${m}`).toLowerCase();
  return `${Number(d)}/${short}`;
}

function initials(desc: string): string {
  const words = desc.trim().split(/\s+/).filter(Boolean);
  return (words[0]?.[0] ?? '?').toUpperCase() + (words[1]?.[0] ?? '').toUpperCase();
}

function fmtAmountInput(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function sourceKeyOf(
  tx: Transaction,
  accountsByName: Map<string, AccountSummary>,
): SourceKey {
  if (tx.cardId) return `card:${tx.cardId}`;
  if (tx.accountLabel) {
    const acc = accountsByName.get(tx.accountLabel);
    if (acc) return `account:${acc.id}`;
    return `label:${tx.accountLabel}`;
  }
  return '';
}

function sourceLabelOf(
  tx: Transaction,
  cardsById: Map<string, Card>,
  accountsByName: Map<string, AccountSummary>,
): string {
  if (tx.cardId) return cardsById.get(tx.cardId)?.name ?? 'Cartão';
  if (tx.accountLabel) return tx.accountLabel;
  // Órfão legado: identificado como tal (conta nos totais vencendo na
  // data; ao editar, exige escolher cartão/conta).
  return 'Sem cartão ou conta';
}

export default function MovesV2(props: MovesV2Props) {
  const {
    month,
    onMonthChange,
    transactions,
    summary,
    suggestions,
    cards,
    accounts,
    loading,
    loadError,
    onRefresh,
    onToast,
    onOpenAdd,
    onDeleteTransaction,
    onUpdateTransaction,
    onFlagTransaction,
    onResolveSuggestion,
    pendingCategorization,
    pendingCategorizationCount,
    onCategorize,
    syncState,
  } = props;

  /* ── Filtros (combinam; o badge conta quantos estão ativos) ── */
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SourceKey>('');
  const [typeFilter, setTypeFilter] = useState<'' | 'in' | 'out'>('');
  const [category, setCategory] = useState('');
  const [period, setPeriod] = useState<'' | '7' | '15' | '30'>('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  /* ── Raiz do portal das sheets (TAREFA 6 · F1) ──────────────────────
     As sheets desta tela (Filtros e Editar lançamento) NÃO podem ser
     filhas do `.screen` (z-index 5): o `.screen` vira o teto de
     empilhamento de tudo dentro dele, e o scrim (z-40) + sheet (z-41)
     ficariam pintados ABAIXO da tabbar (z-26, filha direta do
     `.v2.device`) — o rodapé da sheet (Ver resultados / Salvar) caía
     sob a pílula e o toque ia para a aba. Foi a mesma classe de bug da
     Tarefa 3 (sheet Adicionar). Por isso as sheets são portadas para
     `.v2.device`, como a `#sheet-add` da prévia e a sheet Adicionar do
     porto: o estado e os handlers continuam aqui, só a pintura muda
     de lugar. O `deviceEl` só existe após o mount (efeito), então no
     primeiro render as sheets caem no lugar (fechadas, invisíveis). */
  const [deviceEl, setDeviceEl] = useState<Element | null>(null);
  useEffect(() => {
    setDeviceEl(document.querySelector('.v2.device'));
  }, []);

  /* ── Edição em sheet ── */
  const [editing, setEditing] = useState<Transaction | null>(null);
  // Último lançamento editado: a sheet não esvazia durante a saída.
  const lastEditingRef = useRef<Transaction | null>(null);
  if (editing) lastEditingRef.current = editing;
  const editingShown = editing ?? lastEditingRef.current;
  const [edDesc, setEdDesc] = useState('');
  const [edAmount, setEdAmount] = useState('');
  const [edDate, setEdDate] = useState('');
  const [edType, setEdType] = useState<'in' | 'out'>('out');
  const [edCategory, setEdCategory] = useState('');
  const [edSource, setEdSource] = useState<SourceKey>('');
  /* Exclusão de lançamento manual: confirmação dentro da própria
     sheet de edição (troca o conteúdo, sem empilhar outra folha). */
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Sugestões de recorrência recolhidas por padrão (tarefa 8): a ação
  // não pode ocupar o lugar do lançamento/valor na lista.
  const [suggOpen, setSuggOpen] = useState(false);

  /* ── Revisão de categorização (tarefa 7) ── */
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewSkipped, setReviewSkipped] = useState<Set<string>>(new Set());
  const [reviewTotal, setReviewTotal] = useState(0);
  const [categorizing, setCategorizing] = useState(false);
  const reviewDirtyRef = useRef(false);
  const reviewCurrent =
    pendingCategorization.find((t) => !reviewSkipped.has(t.id)) ?? null;
  const reviewDone = Math.max(0, reviewTotal - pendingCategorizationCount);

  function openReview() {
    setReviewSkipped(new Set());
    setReviewTotal(pendingCategorizationCount);
    reviewDirtyRef.current = false;
    setReviewOpen(true);
  }
  function closeReview() {
    setReviewOpen(false);
    // Totais por categoria (Home/Análise) revalidam ao sair da revisão.
    if (reviewDirtyRef.current) {
      reviewDirtyRef.current = false;
      void onRefresh();
    }
  }
  async function chooseCategory(category: string) {
    if (!reviewCurrent || categorizing) return;
    const tx = reviewCurrent;
    setCategorizing(true);
    try {
      const result = await onCategorize(tx, category);
      reviewDirtyRef.current = true;
      if (result.appliedTo > 0) {
        onToast(
          `Categoria salva — ${result.appliedTo} igual(is) também saíram da fila`,
        );
      }
      if (pendingCategorizationCount - 1 - result.appliedTo <= 0) {
        onToast('Tudo categorizado');
        closeReview();
      }
    } catch (err) {
      onToast(friendlyError(err, 'Não consegui salvar a categoria.'));
    } finally {
      setCategorizing(false);
    }
  }

  // Trocar de mês fecha os sheets (o lançamento editado pertence a outro mês).
  useEffect(() => {
    setEditing(null);
    setConfirmingDelete(false);
    setFiltersOpen(false);
  }, [month]);

  const cardsById = useMemo(() => {
    const map = new Map<string, Card>();
    cards.forEach((c) => map.set(c.id, c));
    return map;
  }, [cards]);
  const accountsByName = useMemo(() => {
    const map = new Map<string, AccountSummary>();
    accounts.forEach((a) => map.set(a.name, a));
    return map;
  }, [accounts]);

  const sortedTx = useMemo(
    () => [...transactions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    [transactions],
  );

  /* ── Opções de cartão/conta — só o que existe de verdade ── */
  const sourceOptions = useMemo<SourceOption[]>(() => {
    const opts: SourceOption[] = [{ key: '', label: 'Todos', kind: 'all' }];
    cards.forEach((c) => opts.push({ key: `card:${c.id}`, label: cardPresentation(c).displayName, kind: 'card', cardId: c.id }));
    // Só contas em BRL viram opção de filtro — contas em USD não aparecem
    // em nenhuma lista (decisão do usuário, 2026-12-10, item 4).
    accounts
      .filter((a) => (a.currencyCode || 'BRL') === 'BRL' && !isCreditCardAccount(a))
      .forEach((a) =>
        opts.push({ key: `account:${a.id}`, label: accountDisplayName(a), kind: 'account', accountId: a.id, accountLabel: a.name }),
      );
    // Rótulos de origem que aparecem nos lançamentos mas não são uma conta
    // conhecida (ex.: "Conta corrente" da Pluggy) — também filtráveis.
    const seen = new Set(opts.map((o) => o.label));
    sortedTx.forEach((tx) => {
      if (!tx.cardId && tx.accountLabel && !seen.has(tx.accountLabel)) {
        seen.add(tx.accountLabel);
        opts.push({ key: `label:${tx.accountLabel}`, label: tx.accountLabel, kind: 'label', accountLabel: tx.accountLabel });
      }
    });
    return opts;
  }, [cards, accounts, sortedTx]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    transactions.forEach((t) => counts.set(t.category, (counts.get(t.category) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [transactions]);

  /* ── Lista filtrada (filtros combinam) ── */
  const filtered = useMemo(() => {
    let minDate = '';
    if (period && sortedTx.length > 0) {
      const latest = sortedTx[0].date.slice(0, 10);
      const d = new Date(`${latest}T12:00:00`);
      d.setDate(d.getDate() - Number(period));
      minDate = d.toISOString().slice(0, 10);
    }
    const q = query.trim().toLowerCase();
    return sortedTx.filter((tx) => {
      if (source && sourceKeyOf(tx, accountsByName) !== source) return false;
      if (typeFilter === 'in' && tx.type !== 'CREDIT') return false;
      if (typeFilter === 'out' && tx.type !== 'DEBIT') return false;
      if (category && tx.category !== category) return false;
      if (minDate && tx.date.slice(0, 10) < minDate) return false;
      if (q) {
        const hay = `${tx.description} ${tx.category} ${sourceLabelOf(tx, cardsById, accountsByName)}`.toLowerCase();
        if (!hay.includes(q)) {
          // Busca por valor: "120", "120,50" ou "1.234,56" acham o lançamento.
          const digits = q.replace(/[^\d]/g, '');
          const cents = String(Math.round(tx.amount * 100));
          const formatted = fmtAmountInput(tx.amount);
          if (!digits || (!cents.includes(digits) && !formatted.replace(/[^\d]/g, '').includes(digits))) {
            return false;
          }
        }
      }
      return true;
    });
  }, [sortedTx, source, typeFilter, category, period, query, accountsByName, cardsById]);

  /* Pagamento de fatura, "pagamento recebido" e não-despesa de conta
     (§8.14): listados, mas fora dos totais — a fatura já conta pelo
     ciclo, o pagamento recebido quita o ciclo anterior e transferência
     para si mesmo/aplicação/resgate só mudou o dinheiro de lugar. */
  const isInvoicePayment = (t: Transaction) =>
    (cards.length > 0 &&
      isInvoicePaymentDebit(
        t,
        cards.flatMap((c) => [c.name, c.bankName ?? '']),
      )) ||
    isCardPaymentCredit(t);
  const isNonSoma = (t: Transaction) => isInvoicePayment(t) || nonExpenseLabel(t) !== null;
  /* Contribuição de um lançamento às despesas que somam: débito que
     soma entra, estorno de cartão abate, o resto é 0. */
  const expenseContribution = (t: Transaction) =>
    isNonSoma(t) ? 0 : t.type === 'DEBIT' ? t.amount : t.cardId ? -t.amount : 0;

  const activeFilters =
    (query.trim() ? 1 : 0) + (source ? 1 : 0) + (typeFilter ? 1 : 0) + (category ? 1 : 0) + (period ? 1 : 0);

  /* ── Totais (§8.15, fonte única): sem filtro, o número grande é o
     hero da Home — soma das faturas do ciclo (summary.heroTotal),
     igual ao banco com um cartão. Conta/manual/fixas ficam nas
     seções abaixo e o TOTAL GERAL (hero + conta/manual + fixas)
     aparece como linha secundária rotulada; Entradas = créditos de
     conta que são receita, Saídas/Saldo na base do total geral.
     Com filtro, o número grande vira as despesas que somam da lista
     filtrada, rotulado como filtro. Nunca entradas+saídas em
     absoluto (os "~20 mil" de dez/2026). ── */
  const totals = useMemo(() => {
    let tin = 0;
    let tout = 0;
    filtered.forEach((t) => {
      tout += expenseContribution(t);
      if (t.type === 'CREDIT' && !t.cardId && !isNonSoma(t)) tin += t.amount;
    });
    const general =
      activeFilters === 0 && summary
        ? (summary.generalTotal ?? summary.totalExpenses)
        : Math.round(tout * 100) / 100;
    const hero =
      activeFilters === 0 && summary
        ? (summary.heroTotal ?? summary.totalCards)
        : Math.round(tout * 100) / 100;
    return {
      in: Math.round(tin * 100) / 100,
      out: general,
      total: hero,
      general,
      net: tin - general,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, cards.length, activeFilters, summary]);

  /* ── Total geral do mês (linha "Todos" da folha de Filtros e linha
     secundária sob o número grande): faturas + conta/manual + fixas. ── */
  const monthTotal = summary
    ? (summary.generalTotal ?? summary.totalExpenses)
    : Math.round(sortedTx.reduce((sum, t) => sum + expenseContribution(t), 0) * 100) / 100;

  /* ── Indicador curto da fatura do ciclo (§8.10 + §8.11): fatura
     ATUAL até o momento da decomposição do motor por cartão
     (lançado − estornos, sem parcelas a lançar — a lista abaixo
     soma exatamente esse valor) e vencimento curto. Sem
     decomposição (API antiga), só o caso de um cartão é derivável
     sem inventar rateio: totalCards é a fatura dele. ── */
  const breakdown = summary?.expenseBreakdown;
  const invoiceRows = breakdown
    ? breakdown.cards.map((c) => ({
        cardId: c.cardId,
        cardName: c.cardName,
        dueDate: c.dueDate,
        total: c.total,
      }))
    : summary && summary.expenseCycles.length === 1
      ? [
          {
            cardId: summary.expenseCycles[0].cardId,
            cardName: summary.expenseCycles[0].cardName,
            dueDate: summary.expenseCycles[0].dueDate,
            total: summary.totalCards,
          },
        ]
      : [];

  function clearFilters() {
    setQuery('');
    setSource('');
    setTypeFilter('');
    setCategory('');
    setPeriod('');
  }

  /* ── Totais por fonte (linhas da folha de Filtros) ── */
  const sourceStats = useMemo(() => {
    const map = new Map<SourceKey, { count: number; total: number }>();
    sortedTx.forEach((tx) => {
      const key = sourceKeyOf(tx, accountsByName);
      const cur = map.get(key) ?? { count: 0, total: 0 };
      cur.count += 1;
      cur.total = Math.round((cur.total + expenseContribution(tx)) * 100) / 100;
      map.set(key, cur);
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedTx, accountsByName, cards.length]);

  /* ── Seções por origem (§8.14, pedido do Meykson): cartão × conta
     × manuais × fixas, subtotal de cada uma fechando com a
     decomposição do motor — soma dos subtotais = total geral
     (a seção do cartão, sozinha, é o número grande/hero).
     Com filtro, seções/subtotais refletem o filtrado (fixas, que não
     são lançamento da lista, só aparecem sem filtro). ── */
  const sections = useMemo(() => {
    type Section = {
      key: string;
      title: string;
      note: string;
      subtotal: number;
      txs: Transaction[];
      fixedCount?: number;
    };
    const out: Section[] = [];
    const sumContrib = (txs: Transaction[]) =>
      Math.round(txs.reduce((a, t) => a + expenseContribution(t), 0) * 100) / 100;
    for (const card of cards) {
      const txs = filtered.filter((t) => t.cardId === card.id);
      if (txs.length === 0) continue;
      const bd = breakdown?.cards.find((c) => c.cardId === card.id);
      out.push({
        key: `card:${card.id}`,
        title: `Cartão · ${card.name}`,
        note: activeFilters > 0 ? 'despesas do filtro neste cartão' : 'fatura do ciclo',
        subtotal: activeFilters === 0 && bd ? bd.total : sumContrib(txs),
        txs,
      });
    }
    // Cartão fora da lista de cartões (legado): seção própria, sem sumir.
    const knownCardIds = new Set(cards.map((c) => c.id));
    const orphanCardTxs = filtered.filter((t) => t.cardId && !knownCardIds.has(t.cardId));
    if (orphanCardTxs.length > 0) {
      out.push({
        key: 'card:orphan',
        title: 'Cartão',
        note: 'despesas que somam',
        subtotal: sumContrib(orphanCardTxs),
        txs: orphanCardTxs,
      });
    }
    const accountLabels = [
      ...new Set(
        filtered.filter((t) => !t.cardId && !t.manual).map((t) => t.accountLabel ?? ''),
      ),
    ];
    for (const label of accountLabels) {
      const txs = filtered.filter(
        (t) => !t.cardId && !t.manual && (t.accountLabel ?? '') === label,
      );
      out.push({
        key: `account:${label}`,
        title: label ? `Conta · ${label}` : 'Sem cartão ou conta',
        note: 'fora do cálculo do ciclo',
        subtotal: sumContrib(txs),
        txs,
      });
    }
    const manualTxs = filtered.filter((t) => !t.cardId && t.manual);
    if (manualTxs.length > 0) {
      out.push({
        key: 'manual',
        title: 'Manuais',
        note: 'fora do cálculo do ciclo',
        subtotal: sumContrib(manualTxs),
        txs: manualTxs,
      });
    }
    if (activeFilters === 0 && breakdown && breakdown.fixedTotal > 0) {
      out.push({
        key: 'fixas',
        title: 'Contas fixas',
        note: 'fora do cartão, ainda sem lançamento',
        subtotal: breakdown.fixedTotal,
        txs: [],
        fixedCount: breakdown.fixedCount,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, cards, breakdown, activeFilters]);

  /* ── Edição ── */
  function openEdit(tx: Transaction) {
    setConfirmingDelete(false);
    setEditing(tx);
    setEdDesc(tx.description);
    setEdAmount(fmtAmountInput(tx.amount));
    setEdDate(tx.date.slice(0, 10));
    setEdType(tx.type === 'CREDIT' ? 'in' : 'out');
    setEdCategory(canonicalCategory(tx.category) ?? '');
    const key = sourceKeyOf(tx, accountsByName);
    setEdSource(key.startsWith('label:') ? '' : key);
  }

  async function saveEdit() {
    if (!editing) return;
    const amount = parseBRLInput(edAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      onToast('Informe um valor maior que zero');
      return;
    }
    if (!edDesc.trim()) {
      onToast('Informe uma descrição');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(edDate)) {
      onToast('Informe uma data válida');
      return;
    }
    if (!canonicalCategory(edCategory)) {
      onToast('Escolha uma das categorias padrão');
      return;
    }
    const patch: UpdateTransactionPatch = {
      description: edDesc.trim(),
      amount: Math.round(amount * 100) / 100,
      date: edDate,
      category: edCategory.trim(),
      type: edType === 'in' ? 'CREDIT' : 'DEBIT',
    };
    const opt = sourceOptions.find((o) => o.key === edSource);
    if (opt?.kind === 'card' && opt.cardId) {
      patch.cardId = opt.cardId;
      patch.channel = 'cartao';
    } else if (opt?.kind === 'account' && opt.accountLabel) {
      const acc = accounts.find((a) => a.id === opt.accountId);
      patch.channel =
        editing.channel && editing.channel !== 'cartao'
          ? editing.channel
          : acc?.manual
            ? 'pix'
            : 'debito';
      patch.accountLabel = opt.accountLabel;
    } else {
      onToast('Escolha um cartão ou uma conta para este lançamento');
      return;
    }
    // Otimista (§8.17): fecha e reflete na lista AGORA; a gravação
    // corre em segundo plano no shell (rollback + toast se falhar).
    // Antes: PATCH + bootstrap inteiro com a sheet aberta — era o
    // "editar demora muito" relatado.
    const edited: Transaction = {
      ...editing,
      description: patch.description ?? editing.description,
      amount: patch.amount ?? editing.amount,
      date: patch.date ?? editing.date,
      category: patch.category ?? editing.category,
      categoryPending: false,
      bankCategory: undefined,
      type: patch.type ?? editing.type,
      cardId: patch.cardId,
      channel: patch.channel,
      accountLabel: patch.accountLabel,
    };
    setEditing(null);
    onToast('Lançamento salvo');
    onUpdateTransaction(edited, patch);
  }

  function toggleFlag(flag: 'isRecurring' | 'isFixed') {
    if (!editing) return;
    const prev = editing;
    const next = !(flag === 'isRecurring' ? editing.isRecurring : editing.isFixed);
    const edited: Transaction = { ...editing, [flag]: next, recurrenceSource: 'manual' };
    setEditing(edited);
    onToast(
      next
        ? flag === 'isRecurring'
          ? 'Marcado como recorrente — próximos iguais já chegam classificados'
          : 'Marcado como conta fixa'
        : flag === 'isRecurring'
          ? 'Desmarcado como recorrente'
          : 'Desmarcado como conta fixa',
    );
    onFlagTransaction(edited, { [flag]: next }, () => {
      // Rollback: se a sheet ainda está neste lançamento, volta.
      setEditing((cur) => (cur && cur.id === prev.id ? prev : cur));
    });
  }

  async function confirmDelete() {
    if (!editing || deleting) return;
    const tx = editing;
    setDeleting(true);
    try {
      const revalidated = await onDeleteTransaction(tx);
      setConfirmingDelete(false);
      setEditing(null);
      onToast(
        revalidated
          ? 'Lançamento excluído'
          : 'Excluído, mas os totais podem não ter atualizado',
      );
    } catch (err) {
      // Rollback já feito no shell: o lançamento está de volta na
      // lista; a sheet continua aberta para tentar de novo ou cancelar.
      setConfirmingDelete(false);
      onToast(friendlyError(err, 'Não consegui excluir o lançamento.'));
    } finally {
      setDeleting(false);
    }
  }

  /* ── Sugestões de recorrência ── */
  function resolve(id: string, action: 'confirm' | 'dismiss', kind?: 'fixed' | 'recurring') {
    onToast(
      action === 'dismiss'
        ? 'Sugestão dispensada'
        : kind === 'fixed'
          ? 'Virou conta fixa — próximos meses já chegam classificados'
          : 'Virou recorrente — próximos meses já chegam classificados',
    );
    onResolveSuggestion(id, action, kind);
  }

  const monthName = monthLabel(month).toLowerCase();
  // Mesmo rótulo honesto da Home (§8.16, decisão pura em auto-sync.ts).
  const syncLabel = syncState
    ? syncStatusLabel(
        syncState,
        (iso) =>
          new Date(iso).toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        (iso) =>
          new Date(iso).toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
          }),
        Date.now(),
      )
    : null;
  // §8.10 tarefa 1: skeleton enquanto o mês não chegou (nunca o zero
  // inicial nem os totais do mês anterior); erro sem dado = "—".
  const valuesError = !!loadError && !summary;
  const totalSource = sourceOptions.find((o) => o.key === source);

  const renderTx = (tx: Transaction) => {
    const sub = [
      dateBR(tx.date.slice(0, 10)),
      isInvoicePayment(tx)
        ? tx.type === 'CREDIT'
          ? 'pagamento recebido · não soma'
          : 'pagamento de fatura · não soma'
        : (nonExpenseLabel(tx) ?? tx.category),
      tx.installmentNumber && tx.totalInstallments
        ? `${tx.installmentNumber}/${tx.totalInstallments}`
        : null,
      sourceLabelOf(tx, cardsById, accountsByName),
    ]
      .filter(Boolean)
      .join(' · ');
    const flags = [tx.isFixed ? 'Fixa' : null, tx.isRecurring ? 'Recorrente' : null]
      .filter(Boolean)
      .join(' · ');
    return (
      <button
        type="button"
        className={`tx${tx.type === 'CREDIT' ? ' tx-in' : ''}`}
        key={tx.id}
        onClick={() => openEdit(tx)}
      >
        <span className="tav">{initials(tx.description)}</span>
        <span className="tbody">
          <span className="tname" style={{ display: 'block' }}>
            {tx.description}
          </span>
          <span
            className="tsub"
            style={{
              display: 'block',
              ...(tx.categoryPending && !nonExpenseLabel(tx) ? { color: 'var(--amber)' } : {}),
            }}
          >
            {sub}
            {flags && (
              <>
                {' · '}
                <span style={{ color: 'var(--green-soft)', fontWeight: 600 }}>{flags}</span>
              </>
            )}
          </span>
        </span>
        <strong className={`tval ${tx.type === 'CREDIT' ? 'pos' : 'neg'}`}>
          {tx.type === 'CREDIT' ? '+' : '−'}
          {formatBRL(tx.amount)}
        </strong>
      </button>
    );
  };

  const sheets = (
    <>
      {/* ── Folha de Filtros ── */}
      <Scrim open={filtersOpen} onClick={() => setFiltersOpen(false)} />
      <Sheet open={filtersOpen} keepMounted ariaLabel="Filtros das movimentações">
        <div className="grab" />
        <h3>Filtros</h3>
        <p className="sub">
          {activeFilters > 0
            ? `${activeFilters} filtro(s) ativo(s) — a lista já reflete a seleção.`
            : 'Nenhum filtro ativo — mostrando tudo do mês.'}
        </p>
        <p className="mv-sheet-label">Cartão / conta</p>
        <div style={{ marginBottom: 14 }}>
          {sourceOptions.map((opt) => {
            const stats = opt.key === '' ? { count: sortedTx.length, total: monthTotal } : sourceStats.get(opt.key) ?? { count: 0, total: 0 };
            const on = source === opt.key;
            return (
              <button
                type="button"
                className="sheet-row"
                key={opt.key || 'all'}
                onClick={() => setSource(opt.key)}
              >
                <span className="ic">{opt.kind === 'account' || opt.kind === 'label' ? '🏦' : '💳'}</span>
                <span className="grow">
                  <span className="t1">{opt.label}</span>
                  <br />
                  <span className="t2">
                    {stats.count} lançamento(s) · {formatBRL(stats.total)} de despesas que somam
                  </span>
                </span>
                {on && (
                  <span style={{ color: 'var(--green)', fontWeight: 800, fontSize: 20, flex: 'none' }}>
                    <IconCheck />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="field">
          <label htmlFor="mv-q">Buscar por descrição</label>
          <input
            id="mv-q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ex.: supermercado, Uber, Pix…"
          />
        </div>
        <div className="field">
          <label htmlFor="mv-period">Período</label>
          <select id="mv-period" value={period} onChange={(e) => setPeriod(e.target.value as '' | '7' | '15' | '30')}>
            <option value="">Todo o mês</option>
            <option value="7">Últimos 7 dias</option>
            <option value="15">Últimos 15 dias</option>
            <option value="30">Últimos 30 dias</option>
          </select>
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="mv-type">Tipo</label>
            <select id="mv-type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as '' | 'in' | 'out')}>
              <option value="">Todos</option>
              <option value="in">Entradas</option>
              <option value="out">Saídas</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="mv-cat">Categoria</label>
            <select id="mv-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={clearFilters}>
            Limpar filtros
          </button>
          <button type="button" className="cta" style={{ flex: 1.4 }} onClick={() => setFiltersOpen(false)}>
            Ver resultados
          </button>
        </div>
      </Sheet>

      {/* ── Folha de edição (card sobre a página, nunca inline) ── */}
      <Scrim
        open={!!editing}
        onClick={() => {
          setEditing(null);
          setConfirmingDelete(false);
        }}
      />
      <Sheet open={!!editing} keepMounted ariaLabel="Editar lançamento">
        <div className="grab" />
        {confirmingDelete && editingShown ? (
          <>
            <h3>Excluir lançamento?</h3>
            <p className="sub">
              Você vai apagar{' '}
              <strong>
                {editingShown.description} · {editingShown.type === 'CREDIT' ? '+' : '−'}
                {formatBRL(editingShown.amount)} · {dateFullBR(editingShown.date)}
              </strong>
              . Os totais do mês recalculam sem ele e não dá para desfazer.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="cta ghosty"
                style={{ flex: 1 }}
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="cta mv-delete-confirm"
                style={{ flex: 1.4 }}
                disabled={deleting}
                onClick={confirmDelete}
              >
                {deleting ? 'Excluindo…' : 'Excluir'}
              </button>
            </div>
          </>
        ) : (
          <>
            <h3>Editar lançamento</h3>
            <p className="sub">Altere e salve — a lista reordena pela data de lançamento.</p>
            {editingShown && (
          <>
            <div className="field">
              <label htmlFor="ed-desc">Descrição</label>
              <input id="ed-desc" value={edDesc} onChange={(e) => setEdDesc(e.target.value)} />
            </div>
            <div className="frow">
              <div className="field">
                <label htmlFor="ed-amount">Valor</label>
                <MoneyInput id="ed-amount" value={edAmount} onChange={setEdAmount} />
              </div>
              <div className="field">
                <label htmlFor="ed-date">Data de lançamento</label>
                <input id="ed-date" type="date" value={edDate} onChange={(e) => setEdDate(e.target.value)} />
              </div>
            </div>
            <div className="frow">
              <div className="field">
                <label htmlFor="ed-type">Tipo</label>
                <select id="ed-type" value={edType} onChange={(e) => setEdType(e.target.value as 'in' | 'out')}>
                  <option value="in">Entrada</option>
                  <option value="out">Saída</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ed-cat">Categoria</label>
                <CategoryPicker
                  id="ed-cat"
                  value={edCategory}
                  options={categoryOptions()}
                  onChange={setEdCategory}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="ed-source">Cartão / conta</label>
              <select
                id="ed-source"
                value={edSource}
                onChange={(e) => setEdSource(e.target.value)}
              >
                <option value="">Escolha cartão ou conta</option>
                {sourceOptions
                  .filter((o) => o.kind === 'card' || o.kind === 'account')
                  .map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
              </select>
            </div>

            {/* Marcação recorrente/fixa — POST /api/transactions/flag */}
            <div className="mv-flag-row">
              <button
                type="button"
                className={`mv-flag${editingShown.isRecurring ? ' on' : ''}`}
                                onClick={() => toggleFlag('isRecurring')}
                aria-pressed={!!editingShown.isRecurring}
              >
                <span className="mv-flag-dot" />
                Recorrente
              </button>
              <button
                type="button"
                className={`mv-flag${editingShown.isFixed ? ' on' : ''}`}
                                onClick={() => toggleFlag('isFixed')}
                aria-pressed={!!editingShown.isFixed}
              >
                <span className="mv-flag-dot" />
                Conta fixa
              </button>
            </div>
            <p className="mv-flag-note">
              Marcar aqui aprende a regra: os próximos lançamentos com a mesma descrição já chegam
              classificados sozinhos.
            </p>

            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={() => setEditing(null)}>
                Cancelar
              </button>
              <button type="button" className="cta" style={{ flex: 1.4 }} onClick={saveEdit}>
                Salvar
              </button>
            </div>

            {/* Excluir: só lançamento manual. Importado do banco não
                tem a ação — só a explicação, sem fingir que dá. */}
            {editingShown.manual === true ? (
              <button
                type="button"
                className="mv-delete-btn"
                onClick={() => setConfirmingDelete(true)}
              >
                Excluir lançamento
              </button>
            ) : (
              <p className="mv-delete-note">
                Lançamento importado do banco não pode ser excluído aqui.
              </p>
            )}
          </>
            )}
          </>
        )}
      </Sheet>

      {/* ── Revisão de categorização (tarefa 7): um por vez ── */}
      <Scrim open={reviewOpen} onClick={closeReview} />
      <Sheet open={reviewOpen} keepMounted ariaLabel="Revisar categorização">
        <div className="grab" />
        <h3>Categorizar lançamentos</h3>
        {reviewCurrent ? (
          <>
            <p className="sub">
              {Math.min(reviewDone + 1, reviewTotal)} de {reviewTotal} · escolha a categoria
              padrão — os iguais saem da fila junto e os próximos já chegam classificados.
            </p>
            <div className="mv-review-bar" aria-hidden>
              <span
                style={{
                  width: `${reviewTotal > 0 ? Math.round((reviewDone / reviewTotal) * 100) : 0}%`,
                }}
              />
            </div>
            <div className="mv-review-tx">
              <span className="tav">{initials(reviewCurrent.description)}</span>
              <span className="tbody">
                <span className="tname" style={{ display: 'block' }}>
                  {reviewCurrent.description}
                </span>
                <span className="tsub" style={{ display: 'block' }}>
                  {dateFullBR(reviewCurrent.date)} ·{' '}
                  {sourceLabelOf(reviewCurrent, cardsById, accountsByName)}
                  {reviewCurrent.bankCategory
                    ? ` · o banco chamou de “${reviewCurrent.bankCategory}”`
                    : ''}
                </span>
              </span>
              <strong className={`tval ${reviewCurrent.type === 'CREDIT' ? 'pos' : 'neg'}`}>
                {reviewCurrent.type === 'CREDIT' ? '+' : '−'}
                {formatBRL(reviewCurrent.amount)}
              </strong>
            </div>
            <div className="mv-review-grid" role="listbox" aria-label="Categorias padrão">
              {CANONICAL_CATEGORIES.map((c) => {
                const { Icon } = categoryIcon(c);
                return (
                  <button
                    key={c}
                    type="button"
                    className="mv-review-cat"
                    disabled={categorizing}
                    onClick={() => void chooseCategory(c)}
                  >
                    <span className="cat-picker-ic" aria-hidden>
                      <Icon />
                    </span>
                    {c}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={closeReview}>
                Sair
              </button>
              <button
                type="button"
                className="cta ghosty"
                style={{ flex: 1 }}
                disabled={categorizing}
                onClick={() =>
                  setReviewSkipped((prev) => new Set(prev).add(reviewCurrent.id))
                }
              >
                Pular
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="sub">
              {pendingCategorizationCount > 0
                ? `Você pulou os ${pendingCategorizationCount} restante(s) — eles continuam aguardando aqui.`
                : 'Nenhum lançamento aguardando categorização.'}
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              {pendingCategorizationCount > 0 && (
                <button
                  type="button"
                  className="cta ghosty"
                  style={{ flex: 1 }}
                  onClick={() => setReviewSkipped(new Set())}
                >
                  Revisar os pulados
                </button>
              )}
              <button type="button" className="cta" style={{ flex: 1.4 }} onClick={closeReview}>
                Fechar
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );

  return (
    <>
      <div className="scroll" id="moves-scroll">
        <div className="fade-in">
          <h2 className="screen-title">Movimentações</h2>

          {/* ── Total do mês ── */}
          <div style={{ textAlign: 'center', padding: '8px 0 2px' }}>
            <p className="kicker">
              {activeFilters > 0 ? 'Despesas do filtro' : 'Total despesas'} · {monthName}
            </p>
            <p className="mv-total">
              <LoadingValue loading={loading} error={valuesError} width="3.6em">
                {formatBRL(totals.total)}
              </LoadingValue>
            </p>
            <div className="mv-totals">
              <span>
                Entradas{' '}
                <strong className="pos">
                  <LoadingValue loading={loading} error={valuesError} width="4.8em" className="lv-val">
                    +{formatBRL(totals.in)}
                  </LoadingValue>
                </strong>
              </span>
              <span>
                Saídas{' '}
                <strong>
                  <LoadingValue loading={loading} error={valuesError} width="4.8em" className="lv-val">
                    −{formatBRL(totals.out)}
                  </LoadingValue>
                </strong>
              </span>
              <span>
                Total geral{' '}
                <strong>
                  <LoadingValue loading={loading} error={valuesError} width="4.8em" className="lv-val">
                    {formatBRL(totals.general)}
                  </LoadingValue>
                </strong>
              </span>
              <span>
                Saldo do período{' '}
                <strong className={totals.net >= 0 ? 'pos' : ''} style={totals.net < 0 ? { color: 'var(--red)' } : undefined}>
                  <LoadingValue loading={loading} error={valuesError} width="4.8em" className="lv-val">
                    {totals.net >= 0 ? '+' : '−'}
                    {formatBRL(Math.abs(totals.net))}
                  </LoadingValue>
                </strong>
              </span>
            </div>
            <div style={{ marginTop: 13 }}>
              <select
                className="chip"
                value={month}
                onChange={(e) => onMonthChange(e.target.value)}
                aria-label="Mês das movimentações"
              >
                {STRIP_MONTHS.map((key) => (
                  <option key={key} value={key}>
                    {monthLabel(key)}
                  </option>
                ))}
              </select>
              {syncLabel && (
                <p className="mv-sync-label" role="status">
                  {syncLabel}
                </p>
              )}
            </div>
          </div>

          {/* ── Fatura do ciclo por cartão: indicador curto, sem
              texto explicativo (§8.10 tarefa 2). ── */}
          {(invoiceRows.length > 0 || loading) && (
            <div className="mv-invoice" aria-label="Fatura do ciclo atual por cartão">
              {loading && invoiceRows.length === 0 ? (
                <div className="mv-invoice-row" aria-hidden>
                  <span className="mv-invoice-id">
                    <SkeletonLine width="46%" height={11} margin="2px 0 5px" />
                    <SkeletonLine width="62%" height={13} margin="2px 0" />
                  </span>
                  <LoadingValue loading width="4.6em">
                    {''}
                  </LoadingValue>
                </div>
              ) : null}
              {invoiceRows.map((inv) => (
                <div className="mv-invoice-row" key={inv.cardId}>
                  <span className="mv-invoice-id">
                    <span className="mv-invoice-label">
                      {month === currentMonthKey() ? 'Fatura atual' : `Fatura de ${monthName.split(' de ')[0]}`}
                      {' · vence '}
                      {dateBR(inv.dueDate.slice(0, 10))}
                    </span>
                    <span className="mv-invoice-sub">{inv.cardName}</span>
                  </span>
                  <strong className="mv-invoice-value">
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(inv.total)}
                    </LoadingValue>
                  </strong>
                </div>
              ))}
            </div>
          )}

          {/* ── Busca ── */}
          <label className="mv-search" aria-label="Buscar lançamentos">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.8-3.8" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, cartão ou valor…"
              aria-label="Buscar por nome, cartão ou valor"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Limpar busca">
                ✕
              </button>
            )}
          </label>

          {/* ── Filtros ── */}
          <div className="mv-filter-row">
            <button type="button" className="ghost-pill" onClick={() => setFiltersOpen(true)}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden>
                <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
                <circle cx="16" cy="7" r="2.2" />
                <circle cx="10" cy="17" r="2.2" />
              </svg>
              Filtros
              {activeFilters > 0 && <span className="count-badge">{activeFilters}</span>}
            </button>
            <span className="mv-filter-hint">
              {activeFilters > 0 ? `${activeFilters} ativo(s)` : 'Sem filtros'}
            </span>
            <button
              type="button"
              className="pill-btn mv-add-btn"
              onClick={onOpenAdd}
              aria-label="Adicionar movimentação"
            >
              <IconAdd />
              Adicionar
            </button>
          </div>

          <p className="mv-summary">
            {loading ? (
              <SkeletonLine width="52%" />
            ) : (
              <>
                {filtered.length} lançamento(s) no período
                {totalSource && totalSource.key !== '' ? ` · ${totalSource.label}` : ''} · toque em uma linha
                para editar
              </>
            )}
          </p>

          {loadError && (
            <div className="card" role="alert" style={{ borderColor: 'rgba(255,107,94,.4)', marginBottom: 14 }}>
              <p style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.35 }}>Não consegui carregar seus dados</p>
              <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 4, lineHeight: 1.5 }}>
                O banco de dados não respondeu agora. Os valores ficam indisponíveis até a
                conexão voltar — nada foi inventado.
              </p>
              <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => void onRefresh()}>
                Tentar de novo
              </button>
            </div>
          )}

          {/* ── Fila de categorização (tarefa 7) ── */}
          {pendingCategorizationCount > 0 && (
            <button type="button" className="card mv-queue-card" onClick={openReview}>
              <span className="mv-queue-dot" aria-hidden />
              <span className="grow">
                <span className="t1">
                  {pendingCategorizationCount} aguardando categorização
                </span>
                <span className="t2">
                  Lançamentos sem categoria padrão — revise um por vez, o app aprende.
                </span>
              </span>
              <span className="mv-queue-cta">Revisar</span>
            </button>
          )}

          {/* ── Sugestões de recorrência (recolhível, tarefa 8) ── */}
          {suggestions.length > 0 && (
            <div className="card mv-sugg-card">
              <button
                type="button"
                className="mv-sugg-head"
                aria-expanded={suggOpen}
                onClick={() => setSuggOpen((v) => !v)}
              >
                <span className="mv-sugg-title">
                  Sugestões de recorrência ({suggestions.length})
                </span>
                <span className="mv-sugg-chev" aria-hidden>
                  {suggOpen ? '▴' : '▾'}
                </span>
              </button>
              {suggOpen && (
                <>
                  <p className="mv-sugg-sub">
                    Cobranças que se repetem todo mês — confirme para classificar os próximos
                    automaticamente.
                  </p>
                  {suggestions.map((s) => (
                <div className="mv-sugg" key={s.id}>
                  <div className="grow">
                    <p className="t1">{s.description}</p>
                    <p className="t2">
                      {formatBRL(s.amount)} · {s.occurrences} meses ·{' '}
                      {Math.round(s.confidence * 100)}% de confiança
                      {s.amountStable ? ' · valor estável' : ''}
                    </p>
                  </div>
                  <div className="mv-sugg-actions">
                    <button
                      type="button"
                      className="mv-sugg-btn"
                      onClick={() => resolve(s.id, 'confirm', 'fixed')}
                    >
                      Conta fixa
                    </button>
                    <button
                      type="button"
                      className="mv-sugg-btn"
                      onClick={() => resolve(s.id, 'confirm', 'recurring')}
                    >
                      Recorrente
                    </button>
                    <button
                      type="button"
                      className="mv-sugg-x"
                      onClick={() => resolve(s.id, 'dismiss')}
                      aria-label={`Dispensar sugestão ${s.description}`}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* ── Lista por origem (§8.14): subtotais somam o Total
              despesas do topo — conferência visual entre páginas. ── */}
          {loading ? (
            <div className="card" style={{ padding: '6px 18px' }}>
              <div aria-hidden style={{ padding: '10px 0' }}>
                <SkeletonLine width="90%" />
                <SkeletonLine width="74%" />
                <SkeletonLine width="82%" />
                <SkeletonLine width="66%" />
              </div>
            </div>
          ) : valuesError ? (
            <div className="card" style={{ padding: '6px 18px' }}>
              <p className="mv-empty">Não foi possível carregar os lançamentos.</p>
            </div>
          ) : sections.length === 0 ? (
            <div className="card" style={{ padding: '6px 18px' }}>
              <p className="mv-empty">
                {transactions.length === 0
                  ? `Nenhum lançamento em ${monthName}.`
                  : 'Nenhum lançamento neste mês com esses filtros.'}
              </p>
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.key}>
                <div className="mv-section-head">
                  <span className="mv-section-id">
                    <span className="mv-section-title">{section.title}</span>
                    <span className="mv-section-note">{section.note}</span>
                  </span>
                  <strong className="mv-section-subtotal">
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(section.subtotal)}
                    </LoadingValue>
                  </strong>
                </div>
                <div className="card" style={{ padding: '6px 18px' }}>
                  {section.txs.length > 0 ? (
                    section.txs.map(renderTx)
                  ) : (
                    <div className="tx" aria-label="Contas fixas do mês">
                      <span className="tav">Fx</span>
                      <span className="tbody">
                        <span className="tname" style={{ display: 'block' }}>
                          {section.fixedCount} {section.fixedCount === 1 ? 'conta fixa' : 'contas fixas'}
                        </span>
                        <span className="tsub" style={{ display: 'block' }}>
                          já entram no Total despesas
                        </span>
                      </span>
                      <strong className="tval neg">−{formatBRL(section.subtotal)}</strong>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {deviceEl ? createPortal(sheets, deviceEl) : sheets}
    </>
  );
}
