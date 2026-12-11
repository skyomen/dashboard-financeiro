'use client';

/**
 * Home da versão 2 — Fase 1 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, v63): month
 * strip sincronizado, carousel com 3 slides, quick actions, aviso Pluggy,
 * próximos vencimentos, transações recentes, cartões, patrimônio, gasto do
 * mês, gastos por categoria e receita × despesas. Pull-to-refresh só na
 * Home (puxada longa, ~260px).
 *
 * Zero dados fictícios: todo número vem da API (GET /api/dashboard,
 * GET /api/transactions, GET /api/accounts, GET /api/physical-assets,
 * GET /api/pluggy/items) ou é derivado dela; meses sem dados mostram
 * estados vazios honestos. O modelo de faturamento vive em
 * src/lib/billing.ts — nunca nos arrays da prévia.
 *
 * O 1º slide é o "Total despesas [mês]" (§8.9 + §8.11): ciclo do
 * cartão ATÉ O MOMENTO (lançado − estornos, sem parcelas a lançar)
 * + conta/manuais e fixas do mês. O 3º slide ("Saldo previsto") =
 * saldo atual + receita prevista a receber − total despesas do mês
 * (mesma base). Parcelas a lançar só em Parcelas/projeções. O fundo
 * segue o sinal como na prévia: positivo mantém o azul (bg-all),
 * negativo vira vinho avermelhado (bg-redwine).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addMonths, currentMonthKey, formatBRL, monthLabel, monthShort, parseMonthKey, toMonthKey } from '@/lib/month';
import type {
  AccountSummary,
  Card,
  InvestmentPosition,
  PhysicalAsset,
  Transaction,
} from '@/lib/types';
import { computeWealth } from '@/lib/v2/analysis';
import { syncStatusLabel, type SyncLabelState } from '@/lib/v2/auto-sync';
import { nonExpenseLabel } from '@/lib/categories';
import type { DashboardResponse } from '@/lib/v2/api';
import { BankMark, brandLogo, cardPresentation } from './cardLogos';
import { cardLimitView } from '@/lib/card-limits';
import { LoadingValue, SkeletonLine } from './LoadingValue';
import {
  categoryIcon,
  IconAdd,
  IconCheck,
  IconChevronRight,
  IconFlow,
  IconJump,
  IconLink,
  IconMore,
  IconParcels,
} from './icons';

export type V1PageId = 'parcelas' | 'projecao' | 'contas';

export interface HomeV2Props {
  month: string;
  onMonthChange: (m: string) => void;
  data: DashboardResponse | null;
  transactions: Transaction[];
  accounts: AccountSummary[];
  physicalAssets: PhysicalAsset[];
  /** Posições contáveis (tarefa 11) — Patrimônio total via computeWealth. */
  investmentPositions: InvestmentPosition[];
  /** Conexões Pluggy; null = ainda não carregado (card não aparece). */
  pluggyCount: number | null;
  loading: boolean;
  loadError: string | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onSwitchTab: (tab: 'moves' | 'analysis') => void;
  onOpenV1Page: (page: V1PageId) => void;
  /** Abre a tela de Cartões v2 (Fase 3); com id, abre o detalhe do cartão. */
  onOpenCards: (cardId?: string) => void;
  /** Abre Gastos por categoria com metas v2 (Fase 7). */
  onOpenCategories: () => void;
  /** Abre Patrimônio / Investimentos v2 (Fase 7). */
  onOpenWealth: () => void;
  /** Abre o sheet Mais v2 (Fase 6). */
  onOpenMais: () => void;
  /**
   * Abre o sheet "Nova movimentação" (item 8). A sheet em si vive no
   * V2Shell, filha direta do `.v2.device` — NUNCA dentro desta Home:
   * o `.screen` tem z-index 5 e formaria o teto de empilhamento da
   * sheet, deixando os botões do rodapé pintados ABAIXO da tabbar
   * (z-26) e sem clique (Tarefa 3, 2026-12-10).
   */
  onOpenAdd: () => void;
  onBgChange: (cls: string) => void;
  onPtrPulling: (pulling: boolean) => void;
  /** Estado da sincronização com o banco (§8.15/§8.16): brilho no
   *  total enquanto sincroniza e rótulo honesto de quando o número
   *  é, perto do hero — sem trocar de tela para ver atualizar. */
  syncState?: SyncLabelState;
}

/** 24 meses do strip: jan/2026 – dez/2027 (contínuo, como na prévia). */
const STRIP_MONTHS: string[] = Array.from({ length: 24 }, (_, i) => toMonthKey(2026, i));

const PTR_TRIGGER = 260;
const PTR_SPIN_FROM = 175;

function fmtNum(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

/** Animação de contagem do valor do hero (0 → alvo, 750ms, easeOutCubic). */
function useCountUp(value: number): number {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);
  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (from === value) {
      setDisplay(value);
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 750);
      const e = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (value - from) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return display;
}

export default function HomeV2(props: HomeV2Props) {
  const {
    month,
    onMonthChange,
    data,
    transactions,
    accounts,
    physicalAssets,
    investmentPositions,
    pluggyCount,
    loading,
    loadError,
    onRefresh,
    onToast,
    onSwitchTab,
    onOpenV1Page,
    onOpenCards,
    onOpenCategories,
    onOpenWealth,
    onOpenMais,
    onOpenAdd,
    onBgChange,
    onPtrPulling,
    syncState,
  } = props;

  const summary = data?.summary ?? null;
  // isEmpty = banco conectado, mas ainda sem dados (estado vazio honesto).
  // Com loadError (falha real de conexão) data é null e isEmpty cairia em
  // true — por isso o uso abaixo exige !loadError: erro de conexão e
  // "sem dados" são mensagens diferentes e nunca aparecem juntas.
  const isEmpty = data?.isEmpty ?? true;
  // §8.10 tarefa 1: enquanto o dado do mês não chegou (inicial ou
  // troca de mês sem cache — `loading` do shell), os valores mostram
  // skeleton, nunca o zero inicial nem o número do mês anterior.
  // Erro sem dado mostra "—": zero só quando o dado real é zero.
  const valuesError = !!loadError && !data;
  // Rótulo honesto perto do total (§8.16): sincronizando / dados do
  // banco de HH:MM (coleta na fonte) / atualizado às HH:MM. O número
  // atualiza no lugar quando o sync conclui (bootstrap revalida no
  // shell) — sem trocar de tela.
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
  const syncing = !!syncState?.syncing && !loading;
  const currentKey = currentMonthKey();
  const monthName = monthLabel(month).split(' de ')[0].toLowerCase();
  const nextMonthName = monthLabel(addMonths(month, 1)).split(' de ')[0].toLowerCase();

  /* ── Derivados dos dados reais ── */
  // Patrimônio pela definição ÚNICA (computeWealth, tarefa 11): saldo
  // em contas BRL + investimentos (posições contáveis + contas
  // INVESTMENT de itens sem posições, sem dupla contagem) + bens
  // físicos. Home, Patrimônio, Análise e deck mostram o mesmo total.
  const wealth = useMemo(
    () => computeWealth(accounts, physicalAssets, investmentPositions),
    [accounts, physicalAssets, investmentPositions],
  );
  const balanceBRL = wealth.balanceBRL;
  const investments = wealth.investments;
  const physicalTotal = wealth.physicalTotal;
  const wealthTotal = wealth.total;

  const sortedTx = useMemo(
    () => [...transactions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    [transactions],
  );
  const recentTx = sortedTx.slice(0, 4);
  // Gasto do mês na MESMA base das categorias e do Total despesas
  // (servidor, §8.11): ciclo do cartão até o momento (lançado −
  // estornos) + débitos de conta/órfão lançados no mês + fixas.
  const totalDebit = summary?.spendTotal ?? 0;
  const oneOff = summary?.spendOneOff ?? 0;
  const revenue = summary?.revenue ?? 0;
  // Total GERAL do mês (faturas + conta/manual + fixas): base do
  // Saldo previsto e linha secundária — nunca o número grande.
  const totalExpenses = summary?.generalTotal ?? summary?.totalExpenses ?? summary?.totalToPay ?? 0;
  // Número grande (§8.15, decisão do Meykson: "o app mostra
  // 5.958,98, não esses 4.745,10" — o hero tem que ser a fatura):
  // soma das faturas atuais dos cartões no ciclo do mês, até o
  // momento. Conta/manual/fixas ficam na decomposição abaixo.
  const heroTotal = summary?.heroTotal ?? summary?.totalCards ?? 0;
  /** Receita fixa/recorrente cadastrada ainda a receber no mês
   *  (0 sem cadastro ou já recebida — nunca inventada). */
  const expectedRevenue = summary?.expectedRevenue ?? 0;
  /** Saldo previsto BASEADO NO CICLO (§8.15, modelo fechado do
   *  Meykson): saldo atual + receita prevista − faturas do ciclo
   *  (hero) − fixas/recorrentes do ciclo/mês. Movimentação de conta
   *  fora do ciclo não distorce; ela continua visível em
   *  Movimentações, fora deste cálculo. Sem dados, tudo é 0. */
  const cycleFixedTotal = summary?.cycleFixedTotal ?? summary?.totalFixed ?? 0;
  const projectedBalance = balanceBRL + expectedRevenue - heroTotal - cycleFixedTotal;
  const categories = useMemo(
    () => [...(summary?.categories ?? [])].sort((a, b) => b.amount - a.amount),
    [summary],
  );
  const maxCategory = categories[0]?.amount ?? 0;

  /* ── Carousel (3 slides) ── */
  const [slide, setSlide] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; startT: number; active: boolean }>({
    startX: 0,
    startY: 0,
    startT: 0,
    active: false,
  });
  const trackRef = useRef<HTMLDivElement>(null);

  /** Fundo segue o slide e o sinal do valor (como na prévia):
   *  0 = Total despesas (bg-brl); 1 = Saldo em contas (verde/vermelho
   *  escuro); 2 = Saldo previsto (azul bg-all / vinho bg-redwine). */
  const bgForSlide = useCallback(
    (s: number) =>
      s === 0
        ? 'bg-brl'
        : s === 1
          ? balanceBRL >= 0
            ? 'bg-green'
            : 'bg-reddark'
          : projectedBalance >= 0
            ? 'bg-all'
            : 'bg-redwine',
    [balanceBRL, projectedBalance],
  );

  const goSlide = useCallback(
    (s: number) => {
      const next = Math.max(0, Math.min(2, s));
      setSlide(next);
      onBgChange(bgForSlide(next));
    },
    [bgForSlide, onBgChange],
  );

  // O fundo segue o slide; quando o saldo muda de sinal, reaplica.
  useEffect(() => {
    onBgChange(bgForSlide(slide));
  }, [bgForSlide, slide, onBgChange]);

  const totalExpensesShown = useCountUp(heroTotal);
  const balanceShown = useCountUp(balanceBRL);
  const projectedShown = useCountUp(projectedBalance);

  function onCarouselPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, startT: performance.now(), active: true };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onCarouselPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!dragging && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) setDragging(true);
    if (!dragging) return;
    // Resistência nas bordas (não há 4º slide).
    let resisted = dx;
    if ((slide === 0 && dx > 0) || (slide === 2 && dx < 0)) resisted = dx * 0.4;
    setDragX(resisted);
  }
  function onCarouselPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d.active) return;
    d.active = false;
    if (dragging) {
      const dx = e.clientX - d.startX;
      const dt = Math.max(1, performance.now() - d.startT);
      const width = trackRef.current?.clientWidth ?? 360;
      const velocity = dx / dt;
      if (dx < -width * 0.18 || velocity < -0.4) goSlide(slide + 1);
      else if (dx > width * 0.18 || velocity > 0.4) goSlide(slide - 1);
      setDragX(0);
      setDragging(false);
    }
  }

  /* ── Month strip ── */
  const stripRef = useRef<HTMLDivElement>(null);
  const stripAnimUntil = useRef(0);
  const scrollTimer = useRef<number | null>(null);

  const centerMonth = useCallback((key: string, behavior: ScrollBehavior) => {
    const strip = stripRef.current;
    if (!strip) return;
    const item = strip.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (!item) return;
    stripAnimUntil.current = Date.now() + 520;
    strip.scrollTo({ left: item.offsetLeft - (strip.clientWidth - item.offsetWidth) / 2, behavior });
  }, []);

  // Centraliza o mês selecionado (na montagem, sem animação; depois, suave).
  const firstCenter = useRef(true);
  useEffect(() => {
    centerMonth(month, firstCenter.current ? 'auto' : 'smooth');
    firstCenter.current = false;
  }, [month, centerMonth]);

  function onStripScroll() {
    if (Date.now() < stripAnimUntil.current) return;
    if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => {
      const strip = stripRef.current;
      if (!strip) return;
      const center = strip.scrollLeft + strip.clientWidth / 2;
      let bestEl: HTMLElement | null = null;
      let bestDist = Infinity;
      const items = strip.querySelectorAll<HTMLElement>('.m-item');
      for (let i = 0; i < items.length; i++) {
        const el = items[i];
        const c = el.offsetLeft + el.offsetWidth / 2;
        const dist = Math.abs(c - center);
        if (dist < bestDist) {
          bestDist = dist;
          bestEl = el;
        }
      }
      const key = bestEl?.dataset.key;
      if (key && key !== month) onMonthChange(key);
    }, 130);
  }

  const jumpVisible = month !== currentKey;
  const jumpFlip = month > currentKey; // mês futuro → a seta aponta para trás

  /* ── Pull-to-refresh (só na Home) ── */
  const scrollRef = useRef<HTMLDivElement>(null);
  const ptrRef = useRef({ startY: 0, startX: 0, active: false, ready: false });
  const [ptrOffset, setPtrOffset] = useState(0);
  const [ptrSnap, setPtrSnap] = useState(false);
  const [ptrLoading, setPtrLoading] = useState(false);
  const [ptrVisible, setPtrVisible] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    function onTouchStart(e: TouchEvent) {
      if (el!.scrollTop <= 0) {
        ptrRef.current = { startY: e.touches[0].clientY, startX: e.touches[0].clientX, active: true, ready: false };
      }
    }
    function onTouchMove(e: TouchEvent) {
      const p = ptrRef.current;
      if (!p.active) return;
      const dy = e.touches[0].clientY - p.startY;
      const dx = e.touches[0].clientX - p.startX;
      if (dy > 0 && el!.scrollTop <= 0 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        e.preventDefault();
        const pull = 110 * (1 - Math.exp(-dy / 90));
        setPtrSnap(false);
        setPtrOffset(pull);
        /* TAREFA 6 · F3: o gatilho e a opacidade do spinner usam o
           arraste BRUTO (dy), como na prévia (THRESH=260, spinner a
           partir de 175px). O `pull` com resistência tende a no máximo
           110, então comparar `pull >= PTR_TRIGGER (260)` nunca
           disparava o refresh — só a resposta visual funcionava. */
        setPtrVisible(Math.max(0, Math.min(1, (dy - PTR_SPIN_FROM) / 65)));
        p.ready = dy >= PTR_TRIGGER;
        onPtrPulling(pull > 2);
      }
    }
    async function onTouchEnd() {
      const p = ptrRef.current;
      if (!p.active) return;
      p.active = false;
      if (p.ready) {
        setPtrSnap(true);
        setPtrOffset(54);
        setPtrVisible(1);
        setPtrLoading(true);
        try {
          await onRefresh();
        } finally {
          setPtrLoading(false);
          setPtrOffset(0);
          setPtrVisible(0);
          onPtrPulling(false);
        }
      } else {
        setPtrSnap(true);
        setPtrOffset(0);
        setPtrVisible(0);
        onPtrPulling(false);
      }
    }
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [onRefresh, onPtrPulling]);

  /* ── Promo Pluggy ──
     Só aparece quando NÃO existe nenhuma conexão (pluggyCount === 0
     conhecido). Com conexão, ou enquanto não sabemos (null:
     carregando/falha), não aparece. Dispensável pelo X. */
  const [promoDismissed, setPromoDismissed] = useState(false);
  const showPromo = pluggyCount === 0 && !promoDismissed;

  /* ── Próximos vencimentos ── */
  const timeline = summary?.timeline ?? [];
  const period = summary?.paymentPeriods?.[0];
  const incomeDay = summary?.incomeDay ?? 5;
  const timelineCovers = summary?.timelineCovers ?? true;
  const periodTotalDue = period?.totalDue ?? timeline.filter((e) => e.kind !== 'income').reduce((s, e) => s + Math.abs(e.amount), 0);
  const periodBalanceAfter = period?.balanceAfter ?? revenue - periodTotalDue;
  const periodPct = revenue > 0 ? Math.round((periodTotalDue / revenue) * 100) : 0;

  const cardById = useMemo(() => {
    const map = new Map<string, Card>();
    (data?.cards ?? []).forEach((c) => map.set(c.id, c));
    return map;
  }, [data]);

  const gastoPct = totalDebit > 0 ? Math.round((oneOff / totalDebit) * 100) : 0;
  const rxDespPct = revenue > 0 ? Math.round((totalDebit / revenue) * 100) : 0;
  const rxSaldo = revenue - totalDebit;

  const monthTitle = month === currentKey ? 'Gasto este mês' : `Gasto em ${monthName}`;

  return (
    <>
      {/* Spinner do pull-to-refresh */}
      <div
        className={`ptr${ptrLoading ? ' loading' : ''}`}
        style={{ opacity: ptrVisible, transform: ptrOffset > 0 && !ptrLoading ? `translateY(${ptrOffset * 0.45}px)` : undefined }}
      >
        <div
          className="ptr-spin"
          style={
            !ptrLoading && ptrOffset > 0
              ? { transform: `rotate(${ptrOffset * 4.2}deg)` } // prévia: rotate(off*4.2), off = arraste com resistência
              : undefined
          }
        />
      </div>

      <div className="scroll" id="home-scroll" ref={scrollRef}>
        <div
          className={`ptr-wrap${ptrSnap ? ' snap' : ''}`}
          style={ptrOffset ? { transform: `translateY(${ptrOffset}px)` } : undefined}
        >
          {/* ── Month strip ── */}
          <div className="month-strip-wrap">
            <div className="month-strip" id="month-strip" ref={stripRef} onScroll={onStripScroll} aria-label="Mês de referência — deslize para trocar">
              <div className="month-track" id="month-track">
                {STRIP_MONTHS.map((key) => {
                  const { year, monthIndex0 } = parseMonthKey(key);
                  const isJan = monthIndex0 === 0;
                  return (
                    <span key={key} style={{ display: 'contents' }}>
                      {isJan && <span className="m-year">{year}</span>}
                      <button
                        type="button"
                        className={`m-item${key === month ? ' on' : ''}`}
                        data-key={key}
                        onClick={() => onMonthChange(key)}
                        aria-current={key === month ? 'true' : undefined}
                      >
                        <span className="m-ab">{monthShort(key)}</span>
                        <span className="m-yr">’{String(year).slice(2)}</span>
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              className={`month-jump${jumpVisible ? ' show' : ''}`}
              onClick={() => onMonthChange(currentKey)}
              aria-label="Voltar ao mês atual"
              title="Voltar ao mês atual"
            >
              <IconJump style={jumpFlip ? { transform: 'scaleX(-1)' } : undefined} />
            </button>
          </div>

          {/* ── Carousel ── */}
          <div
            className={`carousel${dragging ? ' dragging' : ''}`}
            id="acct-carousel"
            onPointerDown={onCarouselPointerDown}
            onPointerMove={onCarouselPointerMove}
            onPointerUp={onCarouselPointerUp}
            onPointerCancel={onCarouselPointerUp}
          >
            <div
              className="carousel-track"
              ref={trackRef}
              style={{ transform: `translateX(calc(${-slide * 100}% + ${dragX}px))` }}
            >
              <div className="slide" aria-hidden={slide !== 0}>
                <div className="hero">
                  <p className="acct-label">
                    Total despesas · <span>{monthName}</span>
                  </p>
                  <p className="balance">
                    <small>R$</small> 
                    <LoadingValue loading={loading} error={valuesError} syncing={syncing} width="3.8em">
                      {fmtNum(totalExpensesShown)}
                    </LoadingValue>
                  </p>
                  <button type="button" className="contas-pill" onClick={() => onSwitchTab('moves')}>
                    Contas <span style={{ color: 'var(--ink-55)' }}>›</span>
                  </button>
                  {/* Decomposição (§8.15): o número grande é a fatura
                      do ciclo (linha de cartão); conta/manual e fixas
                      são linhas próprias fora dele, e o total geral
                      fecha a soma como linha secundária rotulada.
                      Parcelas a lançar fora daqui. */}
                  {loading ? (
                    <div className="hero-sub" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }} aria-hidden>
                      <SkeletonLine width="78%" height={12} margin="4px 0" />
                      <SkeletonLine width="64%" height={12} margin="4px 0" />
                      <SkeletonLine width="52%" height={12} margin="4px 0" />
                    </div>
                  ) : summary?.expenseBreakdown ? (
                    <p className="hero-sub" style={{ lineHeight: 1.55 }}>
                      {summary.expenseBreakdown.cards.length === 1
                        ? `Cartão · ciclo ${summary.expenseBreakdown.cards[0].cycleStart.slice(8, 10)}/${summary.expenseBreakdown.cards[0].cycleStart.slice(5, 7)}–${summary.expenseBreakdown.cards[0].cycleEnd.slice(8, 10)}/${summary.expenseBreakdown.cards[0].cycleEnd.slice(5, 7)} ${formatBRL(summary.expenseBreakdown.totalCards)}`
                        : `Cartões · vencem em ${nextMonthName} ${formatBRL(summary.expenseBreakdown.totalCards)}`}
                      <br />
                      Conta/manual de {monthName} {formatBRL(summary.expenseBreakdown.accountTotal)}
                      {' · '}fixas {formatBRL(summary.expenseBreakdown.fixedTotal)}
                      <br />
                      Total geral do mês {formatBRL(totalExpenses)}
                      {summary.expenseBreakdown.cards.some((c) => c.creditsTotal > 0) && (
                        <>
                          <br />
                          estornos abatendo{' '}
                          {formatBRL(
                            summary.expenseBreakdown.cards.reduce(
                              (a, c) => a + c.creditsTotal,
                              0,
                            ),
                          )}
                        </>
                      )}
                    </p>
                  ) : (
                    <p className="hero-sub" style={{ lineHeight: 1.55 }}>
                      Fatura do ciclo que vence em {nextMonthName}
                      <br />conta, manuais e fixas de {monthName} abaixo
                    </p>
                  )}
                  {/* De quando o número é (§8.16): sincronizando com
                      brilho no total, ou a hora da coleta no banco /
                      da última atualização. Sem conexão, sem rótulo. */}
                  {syncLabel && !loading && (
                    <p
                      className="hero-sub"
                      style={{ lineHeight: 1.55, marginTop: 2 }}
                      aria-live="polite"
                    >
                      {syncLabel}
                    </p>
                  )}
                </div>
              </div>
              <div className="slide" aria-hidden={slide !== 1}>
                <div className="hero">
                  <p className="acct-label">Saldo atual · todas as contas</p>
                  <p className="balance">
                    <small>R$</small> 
                    <LoadingValue loading={loading} error={valuesError} syncing={syncing} width="3.8em">
                      {fmtNum(balanceShown)}
                    </LoadingValue>
                  </p>
                  <button type="button" className="contas-pill" onClick={() => onSwitchTab('moves')}>
                    Contas <span style={{ color: 'var(--ink-55)' }}>›</span>
                  </button>
                  <p className="hero-sub">Contas em BRL, no saldo de hoje</p>
                </div>
              </div>
              <div className="slide" aria-hidden={slide !== 2}>
                <div className="hero">
                  <p className="acct-label">Saldo previsto · fim do mês</p>
                  <p className="balance">
                    <small>R$</small> 
                    <LoadingValue loading={loading} error={valuesError} syncing={syncing} width="3.8em">
                      {fmtNum(projectedShown)}
                    </LoadingValue>
                  </p>
                  <button type="button" className="contas-pill" onClick={() => onSwitchTab('moves')}>
                    Contas <span style={{ color: 'var(--ink-55)' }}>›</span>
                  </button>
                  {loading ? (
                    <div className="hero-sub" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }} aria-hidden>
                      <SkeletonLine width="62%" height={12} margin="4px 0" />
                      <SkeletonLine width="70%" height={12} margin="4px 0" />
                      <SkeletonLine width="66%" height={12} margin="4px 0" />
                    </div>
                  ) : (
                    <p className="hero-sub" style={{ lineHeight: 1.55 }}>
                      Saldo atual{' '}
                      <LoadingValue error={valuesError} width="4.6em">{formatBRL(balanceBRL)}</LoadingValue>
                      <br />+ receita prevista{' '}
                      <LoadingValue error={valuesError} width="4.6em">{formatBRL(expectedRevenue)}</LoadingValue>
                      <br />− fatura do ciclo{' '}
                      <LoadingValue error={valuesError} width="4.6em">{formatBRL(heroTotal)}</LoadingValue>
                      <br />− fixas/recorrentes do ciclo{' '}
                      <LoadingValue error={valuesError} width="4.6em">{formatBRL(cycleFixedTotal)}</LoadingValue>
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="dots" id="acct-dots">
            {[0, 1, 2].map((i) => (
              <i key={i} className={slide === i ? 'on' : ''} onClick={() => goSlide(i)} />
            ))}
          </div>

          {/* ── Quick actions ── */}
          <div className="quick" id="quick-actions">
            <button type="button" onClick={onOpenAdd}>
              <span className="qc">
                <IconAdd />
              </span>
              Adicionar
            </button>
            <button type="button" onClick={() => onOpenV1Page('parcelas')}>
              <span className="qc">
                <IconParcels />
              </span>
              Parcelas
            </button>
            <button type="button" onClick={() => onOpenV1Page('projecao')}>
              <span className="qc">
                <IconFlow />
              </span>
              Fluxo de Caixa
            </button>
            <button type="button" onClick={onOpenMais}>
              <span className="qc">
                <IconMore />
              </span>
              Mais
            </button>
          </div>

          {/* ── Aviso Pluggy ── */}
          {showPromo && (
            <div className="promo" id="promo-card">
              <div style={{ flex: 1 }}>
                <h4>Seus cartões, sem planilha</h4>
                <p>Conecte via Open Finance e veja limite, saldo consumido e a fatura de cada ciclo em um só lugar.</p>
              </div>
              <div className="promo-ic" aria-hidden="true">
                <IconLink />
              </div>
              <button type="button" className="x" onClick={() => setPromoDismissed(true)} aria-label="Dispensar">
                ✕
              </button>
            </div>
          )}

          {/* ── Erro de carregamento (banco inacessível) ── */}
          {loadError && (
            <div className="card load-error" role="alert" style={{ borderColor: 'rgba(255,107,94,.4)' }}>
              <p style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.35 }}>
                Não consegui carregar seus dados
              </p>
              <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 4, lineHeight: 1.5 }}>
                O banco de dados não respondeu agora. Os valores ficam indisponíveis até a
                conexão voltar — nada foi inventado.
              </p>
              <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => void onRefresh()}>
                Tentar de novo
              </button>
            </div>
          )}

          <div className="stagger">
            {/* ── Próximos vencimentos ── */}
            <div>
              <div className="sec-head">
                <h3>Próximos vencimentos</h3>
                <button type="button" onClick={() => onOpenV1Page('contas')}>
                  Ver tudo
                </button>
              </div>
              <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', margin: '-4px 2px 10px', lineHeight: 1.5 }}>
                O que vence em {monthName} — a fatura deste mês é o consumo do mês anterior no cartão.
              </p>
              <div className="card">
                {loading ? (
                  <div aria-hidden style={{ minHeight: 132 }}>
                    <SkeletonLine width="84%" />
                    <SkeletonLine width="64%" />
                    <SkeletonLine width="92%" />
                    <SkeletonLine width="52%" />
                  </div>
                ) : valuesError ? (
                  <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                    Não foi possível carregar os vencimentos.
                  </p>
                ) : timeline.length === 0 ? (
                  <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                    Nenhum vencimento neste mês.
                    {isEmpty && !loadError && ' Conecte suas contas ou cadastre lançamentos — até lá, os números ficam em zero.'}
                  </p>
                ) : (
                  <>
                    <div style={{ display: 'flex', gap: 13, alignItems: 'flex-start' }}>
                      <span className="cover-ic">
                        <IconCheck />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ fontSize: '16.5px', fontWeight: 700, lineHeight: 1.3 }}>
                          {timelineCovers
                            ? `A receita do dia ${incomeDay} cobre os vencimentos`
                            : `A receita do dia ${incomeDay} não cobre os vencimentos`}
                        </p>
                        <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 3, lineHeight: 1.5 }}>
                          {period ? (
                            <>
                              {/* TAREFA 6 · F7: quando o período é um dia só
                                  (startDay === endDay), o singular — "O dia 5
                                  soma …" em vez de "Os dias 5 e 5 somam …". */}
                              {period.startDay === period.endDay ? (
                                <>
                                  O dia {period.startDay} soma{' '}
                                  <strong style={{ color: '#fff' }}>{formatBRL(periodTotalDue)}</strong> dos{' '}
                                  {formatBRL(revenue)} de receita. Depois de pagá-lo, sobram{' '}
                                  <strong className={periodBalanceAfter >= 0 ? 'pos' : 'neg'}>
                                    {formatBRL(periodBalanceAfter)}
                                  </strong>
                                  .
                                </>
                              ) : (
                                <>
                                  Os dias {period.startDay} e {period.endDay} somam{' '}
                                  <strong style={{ color: '#fff' }}>{formatBRL(periodTotalDue)}</strong> dos{' '}
                                  {formatBRL(revenue)} de receita. Depois de pagá-los, sobram{' '}
                                  <strong className={periodBalanceAfter >= 0 ? 'pos' : 'neg'}>
                                    {formatBRL(periodBalanceAfter)}
                                  </strong>
                                  .
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              Os vencimentos do mês somam{' '}
                              <strong style={{ color: '#fff' }}>{formatBRL(periodTotalDue)}</strong> dos{' '}
                              {formatBRL(revenue)} de receita.
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="bar">
                      <i className={timelineCovers ? 'ok' : ''} style={{ width: `${Math.min(100, periodPct)}%` }} />
                    </div>
                    <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', marginTop: 8 }}>
                      {periodPct}% da receita comprometida com os vencimentos
                      {period
                        ? period.startDay === period.endDay
                          ? ` do dia ${period.startDay}`
                          : ` dos dias ${period.startDay} e ${period.endDay}`
                        : ' do mês'}
                    </p>
                    <div style={{ height: 1, background: 'rgba(255,255,255,.07)', margin: '14px 0 2px' }} />
                    {timeline.slice(0, 4).map((ev) => (
                      <div className="due-row" key={ev.id}>
                        <span className={`due-day${ev.kind === 'income' ? ' in' : ''}`}>{ev.day}</span>
                        <span className="grow">
                          <span className="t1">{ev.label}</span>
                          {ev.detail && <span className="t2">{ev.detail}</span>}
                        </span>
                        <strong className={ev.kind === 'income' ? 'pos' : ''}>
                          {ev.kind === 'income' ? '+' : ''}
                          {formatBRL(Math.abs(ev.amount))}
                        </strong>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* ── Transações recentes ── */}
            <div>
              <div className="sec-head">
                <h3>Transações recentes</h3>
                <button type="button" onClick={() => onSwitchTab('moves')}>
                  Ver tudo
                </button>
              </div>
              <div className="card" style={{ padding: '6px 18px' }}>
                {loading ? (
                  <div aria-hidden style={{ padding: '10px 0' }}>
                    <SkeletonLine width="88%" />
                    <SkeletonLine width="72%" />
                    <SkeletonLine width="80%" />
                  </div>
                ) : valuesError ? (
                  <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5, padding: '12px 0' }}>
                    Não foi possível carregar os lançamentos.
                  </p>
                ) : recentTx.length === 0 ? (
                  <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5, padding: '12px 0' }}>
                    Nenhum lançamento em {monthLabel(month).toLowerCase()}.
                  </p>
                ) : (
                  recentTx.map((tx) => {
                    const card = tx.cardId ? cardById.get(tx.cardId) : undefined;
                    const sub = [
                      dateBR(tx.date.slice(0, 10)),
                      nonExpenseLabel(tx) ?? tx.category,
                      tx.installmentNumber && tx.totalInstallments
                        ? `${tx.installmentNumber}/${tx.totalInstallments}`
                        : null,
                      card ? card.name : tx.accountLabel ?? 'Sem cartão ou conta',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <div className="tx" key={tx.id}>
                        <span className="tav">{initials(tx.description)}</span>
                        <span className="tbody">
                          <span className="tname">{tx.description}</span>
                          <span className="tsub">{sub}</span>
                        </span>
                        <strong className={`tval ${tx.type === 'CREDIT' ? 'pos' : 'neg'}`}>
                          {tx.type === 'CREDIT' ? '+' : '−'}
                          {formatBRL(tx.amount)}
                        </strong>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* ── Cartões ── */}
            <div>
              <div className="sec-head">
                <h3>Cartões</h3>
                <button type="button" onClick={() => onOpenCards()}>
                  Ver tudo
                </button>
              </div>
              <div>
                {(data?.cards ?? []).length === 0 ? (
                  <div className="card">
                    {loading ? (
                      <div aria-hidden>
                        <SkeletonLine width="62%" />
                        <SkeletonLine width="84%" />
                      </div>
                    ) : (
                      <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                        {valuesError
                          ? 'Não foi possível carregar os cartões.'
                          : 'Nenhum cartão cadastrado ainda. Os cartões aparecem aqui quando você conectar via Open Finance ou cadastrar manualmente — toque em “Ver tudo” para adicionar.'}
                      </p>
                    )}
                  </div>
                ) : (
                  (data?.cards ?? []).map((card) => {
                    const inv = summary?.cards.find((c) => c.cardId === card.id);
                    const account = accounts.find((a) => a.pluggyId === card.id);
                    const pres = cardPresentation(card, account);
                    const view = cardLimitView({
                      limit: card.limit,
                      totalLimit: card.totalLimit,
                      adjustedLimit: card.adjustedLimit,
                      usedLimit: card.usedLimit,
                      availableLimit: card.availableLimit,
                      connectedBalance: account?.balance,
                      invoiceTotal: inv?.invoiceTotal,
                    });
                    const brand = brandLogo(card.variant);
                    const closeKnown = card.closeDay > 0 && card.closeDayKnown !== false;
                    return (
                      <button
                        type="button"
                        className="ccard"
                        key={card.id}
                        onClick={() => onOpenCards(card.id)}
                      >
                        <span className="mini-card" style={{ background: pres.background }}>
                          <BankMark presentation={pres} />
                          {brand ? (
                            <span className={`mc-brand ${brand.cls}`}>
                              <img src={brand.src} alt={brand.alt} />
                            </span>
                          ) : (
                            <span
                              className="mc-brand"
                              style={{ fontSize: 9.5, fontWeight: 700, color: 'rgba(255,255,255,.9)' }}
                            >
                              {pres.variantLabel || `•• ${card.last4}`}
                            </span>
                          )}
                        </span>
                        <span className="grow">
                          <span className="n" style={{ display: 'block' }}>
                            {pres.displayName}
                          </span>
                          <span className="s" style={{ display: 'block' }}>
                            {closeKnown
                              ? `Fecha ${card.closeDay} · vence ${card.dueDay}`
                              : card.dueDay > 0
                                ? `Vence ${card.dueDay}`
                                : 'Ciclo não informado'}
                            
                          </span>
                          {view.hasLimit && (
                            <span className="bar" style={{ display: 'block' }}>
                              <i
                                className={loading ? 'lv-bar' : undefined}
                                style={loading ? undefined : { width: `${Math.min(100, view.pct)}%` }}
                              />
                            </span>
                          )}
                        </span>
                        <span className="ccard-amt" style={{ textAlign: 'right' }}>
                          <span style={{ display: 'block', fontWeight: 700 }}>
                            <LoadingValue loading={loading} error={valuesError} width="4.4em">
                              {formatBRL(view.used)}
                            </LoadingValue>
                          </span>
                          <span className="amt-sub" style={{ display: 'block', fontSize: '12.5px', color: 'var(--ink-55)' }}>
                            <LoadingValue loading={loading} error={valuesError} width="7em">
                              {view.hasLimit ? `de ${formatBRL(view.limit)} · ${view.pct}%` : 'consumido'}
                            </LoadingValue>
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* ── Patrimônio total ── */}
            <div>
              <div className="sec-head">
                <h3>Patrimônio total</h3>
                <button type="button" onClick={onOpenWealth}>
                  Investimentos
                </button>
              </div>
              <div className="card">
                <p style={{ fontSize: 27, fontWeight: 800 }}>
                  <LoadingValue loading={loading} error={valuesError} width="4.8em" className="lv-val">
                    {formatBRL(wealthTotal)}
                  </LoadingValue>
                </p>
                <div className="minirow">
                  <div className="ic">
                    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12a2.5 2.5 0 0 1 2.5 2.5V9" />
                      <path d="M3.5 7.5V17A2.5 2.5 0 0 0 6 19.5h13A2.5 2.5 0 0 0 21.5 17v-5A2.5 2.5 0 0 0 19 9.5H6A2.5 2.5 0 0 1 3.5 7.5Z" />
                      <circle cx="16.8" cy="14.2" r="1.15" fill="#fff" stroke="none" />
                    </svg>
                  </div>
                  <div className="grow">
                    <p className="t1">Saldo em contas</p>
                    <p className="t2">Contas em BRL</p>
                  </div>
                  <p style={{ fontWeight: 700 }}>
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(balanceBRL)}
                    </LoadingValue>
                  </p>
                </div>
                <div className="minirow">
                  <div className="ic">
                    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3.5 17.5 9 11l3.5 3L19 7.5" />
                      <path d="M14.5 7.5H19V12" />
                    </svg>
                  </div>
                  <div className="grow">
                    <p className="t1">Investimentos</p>
                    {loading ? (
                      <p className="t2">Carregando…</p>
                    ) : wealth.positionsCount > 0 ? (
                        <p className="t2">
                          {wealth.positionsCount}{' '}
                          {wealth.positionsCount === 1 ? 'posição ativa' : 'posições ativas'}
                        </p>
                      ) : (
                        <p className="t2">
                          {investments > 0
                            ? 'Contas de investimento'
                            : 'Virão da conexão com o banco'}
                        </p>
                      )}
                  </div>
                  <p style={{ fontWeight: 700 }}>
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(investments)}
                    </LoadingValue>
                  </p>
                </div>
                <div className="minirow">
                  <div className="ic">
                    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 11 12 4l8 7" />
                      <path d="M6 9.5V20h12V9.5" />
                      <path d="M10 20v-5h4v5" />
                    </svg>
                  </div>
                  <div className="grow">
                    <p className="t1">Patrimônio físico</p>
                    <p className="t2">
                      {loading
                        ? 'Carregando…'
                        : physicalAssets.length > 0
                        ? physicalAssets.map((a) => a.name).slice(0, 2).join(' · ') +
                          (physicalAssets.length > 2 ? ` e mais ${physicalAssets.length - 2}` : '')
                          : 'Nenhum bem cadastrado'}
                    </p>
                  </div>
                  <p style={{ fontWeight: 700 }}>
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(physicalTotal)}
                    </LoadingValue>
                  </p>
                </div>
              </div>
            </div>

            {/* ── Gasto este mês (só pontuais) ── */}
            <div>
              <div className="sec-head">
                <h3>{monthTitle}</h3>
                <button type="button" onClick={() => onSwitchTab('analysis')}>
                  Detalhes
                </button>
              </div>
              <div className="card">
                <p style={{ fontSize: 24, fontWeight: 800 }}>
                  <LoadingValue loading={loading} error={valuesError} width="4.4em" className="lv-val">
                    {formatBRL(oneOff)}
                  </LoadingValue>{' '}
                  <span style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 500 }}>
                    de{' '}
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(totalDebit)}
                    </LoadingValue>{' '}
                    do total geral do mês
                  </span>
                </p>
                <div className="bar">
                  <i className={loading ? 'lv-bar' : undefined} style={loading ? undefined : { width: `${gastoPct}%` }} />
                </div>
                <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 10, lineHeight: 1.5 }}>
                  Só lançamentos pontuais já lançados — parcelas e gastos recorrentes ficam de fora
                  desta barra.{' '}
                  {!loading && !valuesError && <span>{gastoPct}% do total geral do mês</span>}
                </p>
              </div>
            </div>

            {/* ── Gastos por categoria ── */}
            <div>
              <div className="sec-head">
                <h3>Gastos por categoria</h3>
                <button type="button" onClick={onOpenCategories}>
                  Detalhes
                </button>
              </div>
              <div className="card" style={{ padding: '6px 18px' }}>
                {loading ? (
                  <div aria-hidden style={{ padding: '10px 0' }}>
                    <SkeletonLine width="86%" />
                    <SkeletonLine width="68%" />
                    <SkeletonLine width="76%" />
                  </div>
                ) : valuesError ? (
                  <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5, padding: '12px 0' }}>
                    Não foi possível carregar as categorias.
                  </p>
                ) : categories.length === 0 ? (
                  <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5, padding: '12px 0' }}>
                    Nenhum gasto por categoria neste mês.
                  </p>
                ) : (
                  categories.map((cat) => {
                    const { Icon, cls } = categoryIcon(cat.name);
                    const pct = maxCategory > 0 ? Math.round((cat.amount / maxCategory) * 100) : 0;
                    return (
                      <div className="minirow" key={cat.categoryId}>
                        <div className={`ic cat-ic ${cls}`} style={cls ? undefined : { color: cat.color }}>
                          <Icon />
                        </div>
                        <div className="grow">
                          <p className="t1">{cat.name}</p>
                          <div className="bar">
                            <i style={{ width: `${Math.max(pct, 2)}%` }} />
                          </div>
                        </div>
                        <p style={{ fontWeight: 700 }}>{formatBRL(cat.amount)}</p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* ── Receita × despesas ── */}
            <div>
              <div className="sec-head">
                <h3>Receita × despesas</h3>
              </div>
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14.5px' }}>
                  <span style={{ color: 'var(--ink-72)' }}>Receita do mês</span>
                  <strong>
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(revenue)}
                    </LoadingValue>
                  </strong>
                </div>
                <div className="bar">
                  <i
                    className={loading ? 'lv-bar' : undefined}
                    style={loading ? undefined : { width: '100%', background: 'linear-gradient(90deg,#2ee6a8,#5eead4)' }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14.5px', marginTop: 16 }}>
                  <span style={{ color: 'var(--ink-72)' }}>Total geral do mês</span>
                  <strong>
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {formatBRL(totalDebit)}
                    </LoadingValue>
                  </strong>
                </div>
                <div className="bar">
                  <i
                    className={loading ? 'lv-bar' : undefined}
                    style={loading ? undefined : { width: `${Math.min(100, rxDespPct)}%` }}
                  />
                </div>
                <p style={{ fontSize: '14.5px', marginTop: 16 }}>
                  Saldo do mês{' '}
                  <strong className={rxSaldo >= 0 ? 'pos' : 'neg'} style={{ float: 'right' }}>
                    <LoadingValue loading={loading} error={valuesError} width="4.6em" className="lv-val">
                      {rxSaldo >= 0 ? '+' : '−'}
                      {formatBRL(Math.abs(rxSaldo))}
                    </LoadingValue>
                  </strong>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Sheet "Nova movimentação": vive no V2Shell (filha direta do
          `.v2.device`), nunca aqui dentro do `.screen` — ver onOpenAdd. ── */}
    </>
  );
}
