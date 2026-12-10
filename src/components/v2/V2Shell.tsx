'use client';

/**
 * Shell da versão 2 — Fase 1 do porto.
 *
 * O quadro do aparelho (`.v2.device`): fundo em 2 camadas com crossfade,
 * topbar com blur neutro de 5 camadas, bottom nav em pílula flutuante de
 * vidro (3 abas), toast e véu de transição. O mês é compartilhado entre
 * as abas (o strip da Home comanda Movimentações e Análise também).
 *
 * Abas:
 *   - Home: HomeV2 (visual v2, dados reais).
 *   - Movimentações: MovesV2 (Fase 2) — lista do mês, filtros, busca,
 *     edição em sheet, marcação recorrente/fixa e sugestões.
 *   - Análise: gráfico v1 de projeção (ProjectionChart) embutido — a
 *     Fase 5 a reconstrói em v2; por enquanto funciona como está.
 *
 * Atalhos que ainda não têm tela v2 (Parcelas, Fluxo de Caixa, Contas
 * fixas) abrem a página v1 correspondente em tela cheia, com um botão
 * "Voltar à Home" — ponte até as fases que as constroem. Cartões já é v2
 * (CardsV2, Fase 3): overlay sobre a Home, com sync por cartão, add
 * manual, OpenFinance e mini-mapa de ATMs. Adicionar e Mais são só toast
 * com a fase de chegada (não há página v1 para eles).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { currentMonthKey } from '@/lib/month';
import type { AccountSummary, PhysicalAsset, RecurrenceSuggestion, Transaction } from '@/lib/types';
import {
  fetchAccounts,
  fetchDashboard,
  fetchPhysicalAssets,
  fetchPluggyItemCount,
  fetchTransactions,
  type DashboardResponse,
} from '@/lib/v2/api';
import Dashboard, { type Page } from '@/components/Dashboard';
import ProjectionChart from '@/components/ProjectionChart';
import CardsV2 from './CardsV2';
import HomeV2, { type V1PageId } from './HomeV2';
import MovesV2 from './MovesV2';
import { SETTLE_LOGO_G1 } from './logo';
import {
  IconAnalysisTab,
  IconAnalysisTop,
  IconArrowLeft,
  IconCardsTop,
  IconHome,
  IconMoves,
  IconSearch,
} from './icons';

type Tab = 'home' | 'moves' | 'analysis';

export default function V2Shell() {
  const [tab, setTab] = useState<Tab>('home');
  const [month, setMonth] = useState<string>(currentMonthKey());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [suggestions, setSuggestions] = useState<RecurrenceSuggestion[]>([]);
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [physicalAssets, setPhysicalAssets] = useState<PhysicalAsset[]>([]);
  const [pluggyCount, setPluggyCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [v1Page, setV1Page] = useState<Page | null>(null);
  const [ptrPulling, setPtrPulling] = useState(false);

  /* ── Cartões v2 (Fase 3): overlay sobre a Home. `cardsOpenId` abre o
     detalhe de um cartão específico (toque num cartão da Home). ── */
  const [cardsOpen, setCardsOpen] = useState(false);
  const [cardsOpenId, setCardsOpenId] = useState<string | null>(null);
  const openCards = useCallback((cardId?: string) => {
    setCardsOpenId(cardId ?? null);
    setCardsOpen(true);
  }, []);

  /* ── Splash (decisão do usuário, 2026-12-10): logo Settle G1 sobre o
     fundo do app; aparece rápido e some sozinho na abertura. Só na
     primeira montagem do shell — voltar de uma página v1 não o reexibe.
     Sem animação quando o usuário prefere movimento reduzido. ── */
  const [splash, setSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSplash(false);
      return;
    }
    const t1 = window.setTimeout(() => setSplashFading(true), 900);
    const t2 = window.setTimeout(() => setSplash(false), 1350);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  /* ── Fundo em 2 camadas (crossfade como o setBg da prévia) ── */
  const bgRef = useRef({ a: 'bg-brl', b: 'bg-brl', onA: true });
  const [bgLayers, setBgLayers] = useState({ a: 'bg-brl', b: 'bg-brl', onA: true });
  const handleBgChange = useCallback((cls: string) => {
    const cur = bgRef.current;
    const current = cur.onA ? cur.a : cur.b;
    if (current === cls) return;
    const next = cur.onA ? { ...cur, b: cls, onA: false } : { ...cur, a: cls, onA: true };
    bgRef.current = next;
    setBgLayers(next);
  }, []);

  /* ── Toast ── */
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  /* ── Véu de transição entre abas ── */
  const [veilOn, setVeilOn] = useState(false);
  const veilTimer = useRef<number | null>(null);
  const switchTab = useCallback(
    (next: Tab) => {
      if (next === tab) return;
      setTab(next);
      setVeilOn(true);
      if (veilTimer.current) window.clearTimeout(veilTimer.current);
      veilTimer.current = window.setTimeout(() => setVeilOn(false), 320);
    },
    [tab],
  );

  /* ── Carregamento (tudo junto; erro → estados vazios + banner) ── */
  const load = useCallback(async (m: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dash, tx, accs, assets, pluggy] = await Promise.all([
        fetchDashboard(m, 60),
        fetchTransactions(m),
        fetchAccounts(),
        fetchPhysicalAssets(),
        fetchPluggyItemCount(),
      ]);
      setData(dash);
      setTransactions(tx.transactions);
      setSuggestions(tx.suggestions ?? []);
      setAccounts(accs);
      setPhysicalAssets(assets);
      setPluggyCount(pluggy);
    } catch (err) {
      setData(null);
      setTransactions([]);
      setSuggestions([]);
      setAccounts([]);
      setPhysicalAssets([]);
      setLoadError(err instanceof Error ? err.message : 'Falha ao carregar os dados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(month);
  }, [month, load]);

  const refresh = useCallback(() => load(month), [load, month]);

  const openV1Page = useCallback((page: V1PageId) => {
    setV1Page(page);
  }, []);

  /* ── Ponte para as páginas v1 (tela cheia, com volta) ── */
  if (v1Page) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setV1Page(null)}
          style={{
            position: 'fixed',
            top: 14,
            left: 14,
            zIndex: 80,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            minHeight: 40,
            padding: '0 16px',
            borderRadius: 999,
            background: 'rgba(18,24,30,.72)',
            border: '1px solid rgba(255,255,255,.16)',
            color: '#fff',
            fontSize: 14,
            fontWeight: 600,
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            cursor: 'pointer',
          }}
        >
          <IconArrowLeft /> Voltar à Home
        </button>
        <Dashboard initialPage={v1Page} />
      </div>
    );
  }

  const cards = data?.cards ?? [];

  return (
    <div className="v2-page">
      <div className={`v2 device${ptrPulling ? ' ptr-pull' : ''}`}>
        {/* Fundos */}
        <div className={`bg-layer ${bgLayers.a}${bgLayers.onA ? ' on' : ''}`} />
        <div className={`bg-layer ${bgLayers.b}${!bgLayers.onA ? ' on' : ''}`} />

        {/* Topbar */}
        <div className="topbar">
          <span className="tb-blur tb-l3" />
          <span className="tb-blur tb-l4" />
          <span className="tb-blur tb-l5" />
          <button
            type="button"
            className="avatar"
            onClick={() => showToast('O Perfil chega na Fase 6 — configurações e dados pessoais')}
            aria-label="Perfil"
          >
            M<span className="dot" />
          </button>
          <button
            type="button"
            className="search-pill"
            onClick={() => showToast('A busca chega na Fase 6')}
          >
            <IconSearch />
            Pesquisar
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => switchTab('analysis')}
            aria-label="Análise"
          >
            <IconAnalysisTop />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => openCards()}
            aria-label="Cartões"
          >
            <IconCardsTop />
          </button>
        </div>

        {/* Abas */}
        {tab === 'home' && (
          <HomeV2
            month={month}
            onMonthChange={setMonth}
            data={data}
            transactions={transactions}
            accounts={accounts}
            physicalAssets={physicalAssets}
            pluggyCount={pluggyCount}
            loading={loading}
            loadError={loadError}
            onRefresh={refresh}
            onToast={showToast}
            onSwitchTab={switchTab}
            onOpenV1Page={openV1Page}
            onOpenCards={openCards}
            onBgChange={handleBgChange}
            onPtrPulling={setPtrPulling}
          />
        )}

        {tab === 'moves' && (
          <MovesV2
            month={month}
            onMonthChange={setMonth}
            transactions={transactions}
            suggestions={suggestions}
            cards={cards}
            accounts={accounts}
            loading={loading}
            loadError={loadError}
            onRefresh={refresh}
            onToast={showToast}
          />
        )}

        {tab === 'analysis' && (
          <div className="scroll" id="analysis-scroll">
            <div className="fade-in" style={{ paddingTop: 8 }}>
              <ProjectionChart projection={data?.projection ?? []} referenceMonth={month} />
            </div>
          </div>
        )}

        {/* Véu de transição */}
        <div className={`veil${veilOn ? ' on' : ''}`} />

        {/* Cartões v2 (Fase 3) — overlay sobre a Home */}
        <CardsV2
          open={cardsOpen}
          onClose={() => setCardsOpen(false)}
          initialCardId={cardsOpenId}
          onInitialCardConsumed={() => setCardsOpenId(null)}
          month={month}
          data={data}
          accounts={accounts}
          onRefresh={refresh}
          onToast={showToast}
        />

        {/* Bottom nav */}
        <nav className="tabbar" id="tabbar">
          <button type="button" className={tab === 'home' ? 'on' : ''} onClick={() => switchTab('home')}>
            <IconHome />
            Home
          </button>
          <button type="button" className={tab === 'moves' ? 'on' : ''} onClick={() => switchTab('moves')}>
            <IconMoves />
            Movimentações
          </button>
          <button type="button" className={tab === 'analysis' ? 'on' : ''} onClick={() => switchTab('analysis')}>
            <IconAnalysisTab />
            Análise
          </button>
        </nav>

        {/* Toast */}
        <div className={`toast${toast ? ' on' : ''}`} role="status">
          {toast}
        </div>

        {/* Splash (só na abertura) */}
        {splash && (
          <div className={`v2-splash${splashFading ? ' fading' : ''}`} aria-hidden>
            <div className="bg-layer bg-brl on" />
            <img src={SETTLE_LOGO_G1} alt="" width={180} height={64} />
          </div>
        )}
      </div>
    </div>
  );
}
