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
 *   - Análise: AnalysisV2 (Fase 5) — a página-apresentação em 6
 *     capítulos (Resumo, Categorias, Ritmo, Maiores, O que ainda vem,
 *     Fechamento), com os dados reais. O ícone de Análise do topo abre
 *     o deck de 6 slides (AnalysisDeck).
 *
 * Adicionar já é v2 (item 8, sheet "Nova movimentação" renderizada aqui
 * no shell, filha direta do `.v2.device`). Parcelas e Contas fixas já
 * são v2 (Fase 4), Cartões já é v2 (Fase 3), o Fluxo de Caixa já é v2
 * (Fase 5, CashFlowV2) e Perfil/Configurações/Mais/Busca já são v2
 * (Fase 6) — overlays e sheet sobre a Home, com dados reais.
 *
 * Fase 8: a ponte para as páginas v1 saiu — todos os destinos do
 * `openV1Page` já são overlays v2 e os componentes v1 foram removidos
 * do repositório (o código continua no histórico do Git).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { currentMonthKey } from '@/lib/month';
import type {
  AccountSummary,
  CategoryGoal,
  DescriptionHint,
  InvestmentPosition,
  PhysicalAsset,
  RecurrenceSuggestion,
  Transaction,
} from '@/lib/types';
import {
  categorizeTransaction as categorizeTransactionApi,
  deleteTransaction as deleteTransactionApi,
  fetchBootstrap,
  fetchProfile,
  syncPluggyItem,
  setPassword,
  updateProfile,
  type BootstrapResponse,
  type DashboardResponse,
  type FixedBillsResponse,
  friendlyError,
} from '@/lib/v2/api';
import { loadPrefs, savePrefs, type V2Prefs } from '@/lib/v2/prefs';
import {
  latestSyncAt,
  staleConnectionIds,
  type ConnectionSyncState,
} from '@/lib/v2/auto-sync';
import { normalizeDescription } from '@/lib/data/recurrence';
import AnalysisDeck from './AnalysisDeck';
import AnalysisV2 from './AnalysisV2';
import AddTransactionSheet from './AddTransactionSheet';
import AddAccountSheet from './AddAccountSheet';
import CardsV2 from './CardsV2';
import CashFlowV2 from './CashFlowV2';
import CategoriesV2 from './CategoriesV2';
import FixedV2 from './FixedV2';
import HomeV2, { type V1PageId } from './HomeV2';
import MovesV2 from './MovesV2';
import OnboardingV2, { type OnboardingData } from './OnboardingV2';
import ParcelsV2 from './ParcelsV2';
import ProfileV2, { type ProfileData, type ProfileView } from './ProfileV2';
import SearchV2 from './SearchV2';
import WealthV2 from './WealthV2';
import { Scrim, Sheet } from './Sheet';
import { SETTLE_LOGO_CREME_SVG } from './logo';
import {
  IconAnalysisTab,
  IconAnalysisTop,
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
  // Fila de categorização (tarefa 7): pendentes de todos os meses da
  // janela, não só do mês selecionado.
  const [pendingCategorization, setPendingCategorization] = useState<Transaction[]>([]);
  const [pendingCategorizationCount, setPendingCategorizationCount] = useState(0);
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [physicalAssets, setPhysicalAssets] = useState<PhysicalAsset[]>([]);
  // Posições de investimento contáveis (tarefa 11) — Home, Patrimônio,
  // Análise e deck leem daqui, com o computeWealth único.
  const [investmentPositions, setInvestmentPositions] = useState<InvestmentPosition[]>([]);
  // null = ainda não sabemos (carregando ou falha): o card da Pluggy só
  // aparece com ZERO conexões conhecidas; havendo conexão, nunca aparece
  // (regra do usuário, 2026-12-11). Antes o inicial era 0 e o card
  // piscava/aparecia mesmo com conexão quando o carregamento falhava.
  const [pluggyCount, setPluggyCount] = useState<number | null>(null);
  // Conexões + última sincronização (§8.15): decide o auto-sync ao
  // abrir e alimenta o rótulo honesto de atualização em Movimentações.
  const [connections, setConnections] = useState<ConnectionSyncState[]>([]);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [autoSyncFailed, setAutoSyncFailed] = useState(false);
  const [autoSyncVersion, setAutoSyncVersion] = useState(0);
  const [bills, setBills] = useState<FixedBillsResponse>({ fixed: [], recurringOnly: [] });
  const [goals, setGoals] = useState<CategoryGoal[]>([]);
  const [hints, setHints] = useState<DescriptionHint[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ptrPulling, setPtrPulling] = useState(false);

  /* ── Cartões v2 (Fase 3): overlay sobre a Home. `cardsOpenId` abre o
     detalhe de um cartão específico (toque num cartão da Home). ── */
  const [cardsOpen, setCardsOpen] = useState(false);
  const [cardsOpenId, setCardsOpenId] = useState<string | null>(null);
  const openCards = useCallback((cardId?: string) => {
    setCardsOpenId(cardId ?? null);
    setCardsOpen(true);
  }, []);

  /* ── Parcelas + Contas fixas v2 (Fase 4): overlays sobre a Home.
     Abertos via openV1Page ('parcelas'/'contas'). ── */
  const [parcelsOpen, setParcelsOpen] = useState(false);
  const [fixedOpen, setFixedOpen] = useState(false);

  /* ── Análise + Fluxo de Caixa v2 (Fase 5): o deck de 6 slides abre
     pelo ícone de Análise do topo; o Fluxo de Caixa abre pelo botão
     "Fluxo de Caixa" da Home (openV1Page 'projecao') e pelos botões
     "Abrir a projeção" da Análise e do deck. ── */
  const [deckOpen, setDeckOpen] = useState(false);
  const [cashFlowOpen, setCashFlowOpen] = useState(false);

  /* ── Adicionar v2 (item 8): sheet "Nova movimentação". O estado vive
     aqui porque a sheet é renderizada como filha DIRETA do `.v2.device`
     (junto ao sheet Mais), nunca dentro da Home/`.screen`: o `.screen`
     tem z-index 5 e deixava a sheet pintada ABAIXO da tabbar (z-26),
     cobrindo os botões Cancelar/Adicionar e roubando o toque
     (Tarefa 3, 2026-12-10). Trocar de mês fecha a sheet (o lançamento
     pertence a outro mês). ── */
  const [addOpen, setAddOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  // Conta criada a partir do bloqueio do Adicionar: volta para lançar.
  const returnToAddRef = useRef(false);
  useEffect(() => {
    setAddOpen(false);
  }, [month]);

  /* ── Perfil + Configurações + Busca v2 (Fase 6) ── */
  const [profileOpen, setProfileOpen] = useState(false);  const [profileInitialView, setProfileInitialView] = useState<ProfileView | null>(null);
  const openProfile = useCallback((view: ProfileView) => {
    setProfileInitialView(view);
    setProfileOpen(true);
  }, []);
  const [searchOpen, setSearchOpen] = useState(false);

  /* ── Categorias com metas + Patrimônio v2 (Fase 7): overlays sobre a
     Home. Abertos pela Home (seções Patrimônio total e Gastos por
     categoria) e pela Análise ("Ver categorias e metas" / "Ver patrimônio
     e investimentos"). ── */
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [wealthOpen, setWealthOpen] = useState(false);

  /* ── Perfil persistente (Tarefa 2): nome + sobrenome + e-mail + foto
     vivem na tabela users (GET + PATCH /api/profile). Sem perfil, o
     estado é vazio honesto — nunca valor inventado. `profileStatus`
     distingue "ainda carregando" de "não foi possível carregar" (ex.:
     banco fora do ar): nesse caso o onboarding não aparece e a Home abre
     com o perfil vazio, em vez de travar o usuário numa tela que não
     consegue salvar. `hasPassword` vem do perfil: sem senha, o
     onboarding exige a etapa da senha antes de entrar. ── */
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProfileData>({ firstName: '', lastName: '', email: '' });
  const [hasPassword, setHasPassword] = useState(false);
  const [profileStatus, setProfileStatus] = useState<'loading' | 'ready' | 'unavailable'>(
    'loading',
  );

  useEffect(() => {
    let cancelled = false;
    fetchProfile()
      .then((saved) => {
        if (cancelled) return;
        setProfile({
          firstName: saved.firstName ?? '',
          lastName: saved.lastName ?? '',
          email: saved.email ?? '',
        });
        setPhotoUrl(saved.photoUrl);
        setHasPassword(saved.hasPassword);
        setProfileStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setProfileStatus('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* Onboarding do primeiro acesso: só quando o perfil foi carregado e
     está incompleto (sem nome, sem sobrenome ou sem e-mail) ou sem senha
     definida. Some depois de concluído. */
  const showOnboarding =
    profileStatus === 'ready' &&
    (!profile.firstName.trim() || !profile.lastName.trim() || !profile.email.trim() || !hasPassword);

  /* ── Preferências de exibição (G8): tema, ocultar valores, reduzir
     animações e notificações — persistem em localStorage (só prefs). ── */
  const [prefs, setPrefs] = useState<V2Prefs>(() => loadPrefs());
  const updatePrefs = useCallback((next: V2Prefs) => {
    setPrefs(next);
    savePrefs(next);
  }, []);

  /* ── Sheet Mais v2 (Fase 6): translúcida, fecha ao tocar fora, ao
     arrastar para baixo (a partir da alça ou do título) ou ao escolher
     um item. Itens confirmados: Tema, Perfil, Configurações. "Dados"
     foi removido — o sheet-data sai junto, não existe aqui. ── */
  const [maisOpen, setMaisOpen] = useState(false);
  const [maisDy, setMaisDy] = useState(0);
  const maisDrag = useRef({ startY: 0, dy: 0, dragging: false, pid: -1 });
  const maisClose = useCallback(() => {
    setMaisOpen(false);
    setMaisDy(0);
    maisDrag.current.dragging = false;
  }, []);
  const maisSheetRef = useRef<HTMLDivElement | null>(null);
  const onMaisPointerDown = (e: React.PointerEvent) => {
    if (!maisOpen) return;
    const t = e.target as HTMLElement;
    const isHandle = t.classList?.contains('grab');
    const isTitle = t.tagName === 'H3';
    if (!isHandle && !isTitle) return;
    maisDrag.current = { startY: e.clientY, dy: 0, dragging: true, pid: e.pointerId };
    try {
      maisSheetRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* Sem captura: o arraste continua valendo até o pointerup. */
    }
    e.preventDefault();
  };
  const onMaisPointerMove = (e: React.PointerEvent) => {
    const d = maisDrag.current;
    if (!d.dragging || e.pointerId !== d.pid) return;
    const dy = e.clientY - d.startY;
    d.dy = dy;
    setMaisDy(dy < 0 ? dy * 0.3 : dy);
  };
  const onMaisPointerUp = (e: React.PointerEvent) => {
    const d = maisDrag.current;
    if (!d.dragging || e.pointerId !== d.pid) return;
    if (d.dy > 90) maisClose();
    else setMaisDy(0);
    d.dragging = false;
  };

  /* ── Splash (decisão do usuário, 2026-12-10): logo do Claude (§7) sobre
     o degradê petróleo do brand (momento de marca); aparece rápido e some
     sozinho na abertura. Só na primeira montagem do shell — voltar de uma
     página v1 não o reexibe. Sem animação quando o usuário prefere
     movimento reduzido. ── */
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

  /* ── Salvamento do perfil (PATCH /api/profile) ── */
  const applySavedProfile = useCallback((saved: {
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    photoUrl: string | null;
    hasPassword: boolean;
  }) => {
    setProfile({
      firstName: saved.firstName ?? '',
      lastName: saved.lastName ?? '',
      email: saved.email ?? '',
    });
    setPhotoUrl(saved.photoUrl);
    setHasPassword(saved.hasPassword);
  }, []);

  /** Dados pessoais (Perfil): salva nome/sobrenome/e-mail no banco. */
  const saveProfile = useCallback(
    async (p: ProfileData) => {
      const saved = await updateProfile({
        firstName: p.firstName.trim(),
        lastName: p.lastName.trim(),
        email: p.email.trim(),
      });
      applySavedProfile(saved);
    },
    [applySavedProfile],
  );

  /** Foto (Perfil): salva ou remove a foto no banco. */
  const savePhoto = useCallback(
    async (url: string | null) => {
      const saved = await updateProfile({ photoUrl: url });
      applySavedProfile(saved);
    },
    [applySavedProfile],
  );

  /** Onboarding: salva o mini cadastro e fecha a tela (o perfil passa a
   * estar completo, então `showOnboarding` desliga sozinho). */
  const saveOnboarding = useCallback(
    async (data: OnboardingData) => {
      const saved = await updateProfile({
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        photoUrl: data.photoUrl,
      });
      applySavedProfile(saved);
      showToast('Perfil salvo. Bem-vindo ao Settle.');
    },
    [applySavedProfile, showToast],
  );

  /** Onboarding (etapa da senha): define a senha de quem está logado e
   * ainda não tem uma. Depois dela, `hasPassword` vira true e o
   * onboarding some — sem ela, não há como entrar. A confirmação já foi
   * validada dentro do componente (senha e confirmação iguais). */
  const setOnboardingPassword = useCallback(async (password: string) => {
    await setPassword(password, password);
    setHasPassword(true);
  }, []);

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

  /* ── Rolagem sempre começa no topo (pedido do usuário, 2026-12-11) ──
     O app abria levemente rolado, com o topo fora da visão. As telas
     remontam a cada troca de aba e os overlays desmontam ao fechar, mas
     três coisas ainda podiam deslocar a rolagem: (1) a restauração de
     rolagem do navegador (documento e scrollers internos) ao recarregar
     ou voltar; (2) o scroll anchoring ajustando o `.scroll` quando
     conteúdo assíncrono (banner/card/dados) entra acima da âncora —
     desligado no CSS (`.v2 .scroll { overflow-anchor: none }`);
     (3) reabrir um overlay durante a animação de fechamento, antes de
     desmontar. Aqui: restauração manual + documento no topo na
     abertura, tela ativa no topo a cada troca de aba e overlays no
     topo a cada abertura. */
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document
      .querySelector('.v2 .screen.active .scroll')
      ?.scrollTo({ top: 0, behavior: 'auto' });
  }, [tab]);

  const anyOverlayOpen =
    cardsOpen || parcelsOpen || fixedOpen || deckOpen || cashFlowOpen ||
    profileOpen || searchOpen || categoriesOpen || wealthOpen;
  useEffect(() => {
    if (!anyOverlayOpen) return;
    // O overlay monta o `.scroll` um ciclo depois do `open` (estado
    // `visible` interno); espera dois frames para resetar já montado.
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        document
          .querySelectorAll('.v2 .overlay .scroll')
          .forEach((el) => el.scrollTo({ top: 0, behavior: 'auto' }));
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [anyOverlayOpen]);

  /* ── Carregamento: UMA chamada bootstrap (rodada 3, entrega 1) ──
     Antes eram 7 rotas em paralelo e ~1.629 chamadas ao repositório por
     carregamento (timeouts de 300s em produção). Agora: GET
     /api/bootstrap, cache por mês em memória (troca de mês instantânea
     com revalidação em background, sem apagar o que está na tela),
     retry limitado com backoff só em falha transitória (rede/5xx) e
     distinção honesta vazio × erro de conexão: banco conectado sem
     dados devolve zeros/isEmpty (estado vazio, sem banner); banner só
     quando não há dado nenhum para mostrar. Sem polling. */
  const cacheRef = useRef(new Map<string, BootstrapResponse>());
  const monthRef = useRef(month);
  monthRef.current = month;
  const loadSeqRef = useRef(0);

  const applyBootstrap = useCallback((b: BootstrapResponse) => {
    cacheRef.current.set(b.month, b);
    if (monthRef.current !== b.month) return;
    setData(b);
    setTransactions(b.transactions);
    setSuggestions(b.suggestions ?? []);
    setPendingCategorization(b.pendingCategorization ?? []);
    setPendingCategorizationCount(b.pendingCategorizationCount ?? 0);
    setAccounts(b.accounts);
    setPhysicalAssets(b.physicalAssets);
    setInvestmentPositions(b.investmentPositions ?? []);
    setPluggyCount(b.pluggyCount);
    setConnections(b.connections ?? []);
    setBills(b.bills);
    setGoals(b.goals);
    setHints(b.descriptionHints ?? []);
    setLoadError(null);
  }, []);

  const load = useCallback(
    async (
      m: string,
      opts?: { force?: boolean; silentError?: boolean },
    ): Promise<boolean> => {
      const seq = ++loadSeqRef.current;
      const cached = cacheRef.current.get(m);
      if (cached && !opts?.force) {
        // Instantâneo do cache; revalida em background sem apagar nada.
        applyBootstrap(cached);
        setLoading(false);
      } else if (!cached) {
        setLoading(true);
      }
      const attempt = async (): Promise<BootstrapResponse> => {
        let lastErr: unknown;
        for (let i = 0; i < 3; i++) {
          try {
            return await fetchBootstrap(m);
          } catch (err) {
            lastErr = err;
            const status = (err as { status?: number })?.status;
            const transient = status === undefined || status >= 500;
            if (!transient || i === 2) throw err;
            await new Promise((r) => setTimeout(r, i === 0 ? 700 : 1800));
          }
        }
        throw lastErr;
      };
      try {
        const b = await attempt();
        cacheRef.current.set(m, b);
        if (seq === loadSeqRef.current) {
          applyBootstrap(b);
          setLoading(false);
        }
        return true;
      } catch (err) {
        if (seq !== loadSeqRef.current || monthRef.current !== m) return false;
        setLoading(false);
        if (cacheRef.current.has(m)) {
          // Já há dado na tela: ele fica (nada some, nada finge que
          // atualizou) e o usuário sabe que a atualização falhou.
          // silentError: quem chamou (exclusão) avisa do seu jeito.
          if (!opts?.silentError) {
            showToast('Não consegui atualizar agora — mostrando os dados já carregados.');
          }
        } else {
          setData(null);
          setTransactions([]);
          setSuggestions([]);
          setPendingCategorization([]);
          setPendingCategorizationCount(0);
          setAccounts([]);
          setPhysicalAssets([]);
          setInvestmentPositions([]);
          setBills({ fixed: [], recurringOnly: [] });
          setGoals([]);
          setHints([]);
          setLoadError(friendlyError(err, 'Falha ao carregar os dados.'));
        }
        return false;
      }
    },
    [applyBootstrap, showToast],
  );

  useEffect(() => {
    load(month);
  }, [month, load]);

  const refresh = useCallback(async () => {
    await load(month, { force: true });
  }, [load, month]);

  /* ── Auto-sync ao abrir (§8.15) ──
     A fatura do banco muda com cada compra; sem sincronizar, o app
     mostrava o número do último sync como se fosse o atual (11/dez:
     R$ 4.745,10 na tela × R$ 4.899,66 no banco — R$ 154,56 de
     lançamentos posteriores ao sync das 15:22). Ao abrir o app,
     Cartões ou Movimentações, conexão ativa sem sync há 15 min ou
     mais sincroniza UMA vez (sequencial, sem polling, sem
     reconectar) e o bootstrap revalida: fatura, lista e totais
     fecham com o banco pela mesma fonte única. Tentativa dentro da
     janela não repete (nem em falha); reabrir depois dela tenta de
     novo. Falha avisa e mantém o rótulo da última atualização —
     número velho nunca se apresenta como atual. */
  const autoSyncAttemptsRef = useRef(new Map<string, number>());
  const autoSyncRunningRef = useRef(false);
  const runAutoSync = useCallback(async () => {
    if (autoSyncRunningRef.current) return;
    const stale = staleConnectionIds(
      connections,
      Date.now(),
      autoSyncAttemptsRef.current,
    );
    if (stale.length === 0) return;
    autoSyncRunningRef.current = true;
    setAutoSyncing(true);
    let failed = false;
    try {
      for (const itemId of stale) {
        autoSyncAttemptsRef.current.set(itemId, Date.now());
        try {
          const res = await syncPluggyItem(itemId);
          if (!res.ok) failed = true;
        } catch {
          failed = true;
        }
      }
      // Dado novo pode ter entrado em qualquer mês: cache inteiro
      // invalida e o mês atual revalida do servidor.
      for (const key of [...cacheRef.current.keys()]) {
        if (key !== monthRef.current) cacheRef.current.delete(key);
      }
      await load(monthRef.current, { force: true, silentError: true });
      setAutoSyncVersion((v) => v + 1);
      setAutoSyncFailed(failed);
      if (failed) {
        showToast(
          'Não consegui sincronizar agora — mostrando a última atualização.',
        );
      }
    } finally {
      autoSyncRunningRef.current = false;
      setAutoSyncing(false);
    }
  }, [connections, load, showToast]);

  useEffect(() => {
    if (tab === 'moves' || cardsOpen || data) void runAutoSync();
    // `data` cobre a abertura do app (primeiro bootstrap); as trocas
    // de aba/overlay reavaliam a janela de 15 min.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, cardsOpen, connections]);

  /* Lançamento salvo: entra na lista na hora (otimista) e o bootstrap
     revalida em background. Se a revalidação falhar, o lançamento
     continua na tela e o toast avisa que os totais não atualizaram. */
  const handleTransactionCreated = useCallback(
    (tx: Transaction) => {
      const txMonth = tx.date.slice(0, 7);
      if (txMonth !== month) {
        cacheRef.current.delete(txMonth);
        setMonth(txMonth);
        return;
      }
      setTransactions((prev) => {
        const next = [tx, ...prev.filter((t) => t.id !== tx.id)].sort((a, b) =>
          b.date.localeCompare(a.date),
        );
        const cached = cacheRef.current.get(month);
        if (cached) cacheRef.current.set(month, { ...cached, transactions: next });
        return next;
      });
      void load(month, { force: true });
    },
    [load, month],
  );

  /* Excluir lançamento manual: some da lista e do cache do mês na
     hora (otimista); se a API recusar/falhar, rollback completo
     (lista + cache) e o erro sobe para a tela avisar. Confirmado no
     servidor, os outros meses em cache são invalidados (projeção/
     comprometido mudam) e o mês atual revalida: se a revalidação
     falhar, o lançamento NÃO ressuscita (o cache já está sem ele) e
     devolve false para a tela avisar que os totais podem não ter
     atualizado. */
  const handleTransactionDeleted = useCallback(
    async (tx: Transaction): Promise<boolean> => {
      const prevTransactions = transactions;
      const prevCache = new Map(cacheRef.current);
      // Invalida revalidação em voo: ela traria o lançamento de volta.
      loadSeqRef.current += 1;
      const next = prevTransactions.filter((t) => t.id !== tx.id);
      setTransactions(next);
      const cached = cacheRef.current.get(month);
      if (cached) {
        cacheRef.current.set(month, {
          ...cached,
          transactions: cached.transactions.filter((t) => t.id !== tx.id),
        });
      }
      try {
        await deleteTransactionApi(tx.id);
      } catch (err) {
        setTransactions(prevTransactions);
        cacheRef.current = prevCache;
        throw err;
      }
      for (const key of [...cacheRef.current.keys()]) {
        if (key !== month) cacheRef.current.delete(key);
      }
      return load(month, { force: true, silentError: true });
    },
    [load, month, transactions],
  );

  /* Categorizar na revisão (tarefa 7): salva no servidor (aprende a
     regra e aplica aos iguais), tira da fila na hora e atualiza a
     lista do mês. Os totais por categoria revalidam quando a revisão
     fecha (onRefresh da tela) — sem um bootstrap por toque. */
  const handleCategorize = useCallback(
    async (tx: Transaction, category: string) => {
      const result = await categorizeTransactionApi(tx.id, category);
      const key = normalizeDescription(tx.description);
      const isSame = (t: Transaction) =>
        t.id === tx.id ||
        (result.learned && t.categoryPending && normalizeDescription(t.description) === key);
      setPendingCategorization((prev) => prev.filter((t) => !isSame(t)));
      setPendingCategorizationCount((prev) =>
        Math.max(0, prev - 1 - result.appliedTo),
      );
      setTransactions((prev) =>
        prev.map((t) =>
          isSame(t) ? { ...t, category, categoryPending: false, bankCategory: undefined } : t,
        ),
      );
      // Cache de outros meses pode ter fila/totais velhos: invalida.
      for (const k of [...cacheRef.current.keys()]) {
        if (k !== month) cacheRef.current.delete(k);
      }
      const cached = cacheRef.current.get(month);
      if (cached) {
        cacheRef.current.set(month, {
          ...cached,
          pendingCategorization: cached.pendingCategorization.filter((t) => !isSame(t)),
          pendingCategorizationCount: Math.max(
            0,
            cached.pendingCategorizationCount - 1 - result.appliedTo,
          ),
          transactions: cached.transactions.map((t) =>
            isSame(t)
              ? { ...t, category, categoryPending: false, bankCategory: undefined }
              : t,
          ),
        });
      }
      return result;
    },
    [month],
  );

  /* Conta manual criada: entra na lista na hora; bootstrap revalida. */
  const handleAccountCreated = useCallback(
    (account: AccountSummary) => {
      setAccounts((prev) => {
        const next = [...prev.filter((a) => a.id !== account.id), account].sort((a, b) =>
          a.name.localeCompare(b.name, 'pt-BR'),
        );
        const cached = cacheRef.current.get(month);
        if (cached) cacheRef.current.set(month, { ...cached, accounts: next });
        return next;
      });
      void load(month, { force: true });
      if (returnToAddRef.current) {
        returnToAddRef.current = false;
        setAddOpen(true);
      }
    },
    [load, month],
  );

  /* Parcelas, Contas fixas e Fluxo de Caixa já são v2 (Fases 4 e 5) —
     abrem como overlay. (Fase 8: a ponte v1 que ficava no fim deste
     despachante saiu junto com os componentes v1.) */
  const openV1Page = useCallback((page: V1PageId) => {
    if (page === 'parcelas') {
      setParcelsOpen(true);
      return;
    }
    if (page === 'contas') {
      setFixedOpen(true);
      return;
    }
    if (page === 'projecao') {
      setCashFlowOpen(true);
      return;
    }
  }, []);

  const cards = data?.cards ?? [];
  const profileInitial = profile.firstName.trim().charAt(0).toUpperCase() || '?';
  const deviceThemeCls =
    prefs.theme === 'escuro' ? ' theme-escuro' : prefs.theme === 'vibrante' ? ' theme-vibrante' : '';
  const devicePrefsCls = `${deviceThemeCls}${prefs.hideValues ? ' values-hidden' : ''}${
    prefs.reduceMotion ? ' reduce-motion' : ''
  }`;

  return (
    <div className="v2-page">
      <div className={`v2 device${ptrPulling ? ' ptr-pull' : ''}${devicePrefsCls}`}>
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
            className={`avatar${photoUrl ? ' has-photo' : ''}`}
            onClick={() => openProfile('profile')}
            aria-label="Perfil"
          >
            {photoUrl ? <img className="profile-img" src={photoUrl} alt="" /> : profileInitial}
            {/* Sem bolinha vermelha (.dot): removida a pedido do usuário
                (2026-12-10, Tarefa 4) — era um selo decorativo sem função
                (nenhum estado de notificação por trás). Não repor. */}
          </button>
          <button type="button" className="search-pill" onClick={() => setSearchOpen(true)}>
            <IconSearch />
            Pesquisar
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setDeckOpen(true)}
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

        {/* Abas — cada tela é um `.screen` (como na prévia): o wrapper
            absoluto com flex-column é o que dá altura limitada ao
            `.scroll` (flex: 1 + overflow-y: auto). Sem ele o `.scroll`
            crescia até a altura do conteúdo e nunca rolava; o gesto
            caía no documento e arrastava o aparelho inteiro, levando
            topbar e tabbar junto (bugs 2 e 3). */}
        {tab === 'home' && (
          <div className="screen active">
            <HomeV2
              month={month}
              onMonthChange={setMonth}
              data={data}
              transactions={transactions}
              accounts={accounts}
              physicalAssets={physicalAssets}
              investmentPositions={investmentPositions}
              pluggyCount={pluggyCount}
              loading={loading}
              loadError={loadError}
              onRefresh={refresh}
              onToast={showToast}
              onSwitchTab={switchTab}
              onOpenV1Page={openV1Page}
              onOpenCards={openCards}
              onOpenCategories={() => setCategoriesOpen(true)}
              onOpenWealth={() => setWealthOpen(true)}
              onOpenMais={() => setMaisOpen(true)}
              onOpenAdd={() => setAddOpen(true)}
              onBgChange={handleBgChange}
              onPtrPulling={setPtrPulling}
            />
          </div>
        )}

        {tab === 'moves' && (
          <div className="screen active">
            <MovesV2
              month={month}
              onMonthChange={setMonth}
              transactions={transactions}
              summary={data?.summary ?? null}
              suggestions={suggestions}
              cards={cards}
              accounts={accounts}
              loading={loading}
              loadError={loadError}
              onRefresh={refresh}
              onToast={showToast}
              onOpenAdd={() => setAddOpen(true)}
              onDeleteTransaction={handleTransactionDeleted}
              pendingCategorization={pendingCategorization}
              pendingCategorizationCount={pendingCategorizationCount}
              onCategorize={handleCategorize}
              syncState={{
                syncing: autoSyncing,
                failed: autoSyncFailed,
                lastSyncAt: latestSyncAt(connections),
                hasConnection: connections.length > 0,
              }}
            />
          </div>
        )}

        {tab === 'analysis' && (
          <div className="screen active">
            <AnalysisV2
              month={month}
              data={data}
              transactions={transactions}
              accounts={accounts}
              physicalAssets={physicalAssets}
              investmentPositions={investmentPositions}
              goals={goals}
              loading={loading}
              loadError={loadError}
              onRefresh={refresh}
              onToast={showToast}
              onOpenCashFlow={() => setCashFlowOpen(true)}
              onOpenCategories={() => setCategoriesOpen(true)}
              onOpenWealth={() => setWealthOpen(true)}
            />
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
          dataLoading={loading}
          dataError={!!loadError && !data}
          onRefresh={refresh}
          onToast={showToast}
          autoSyncing={autoSyncing}
          autoSyncVersion={autoSyncVersion}
        />

        {/* Parcelas v2 (Fase 4) — overlay sobre a Home */}
        <ParcelsV2
          open={parcelsOpen}
          onClose={() => setParcelsOpen(false)}
          month={month}
          data={data}
          bills={bills}
          onRefresh={refresh}
          onToast={showToast}
        />

        {/* Contas fixas v2 (Fase 4) — overlay sobre a Home */}
        <FixedV2
          open={fixedOpen}
          onClose={() => setFixedOpen(false)}
          month={month}
          data={data}
          bills={bills}
          suggestions={suggestions}
          onRefresh={refresh}
          onToast={showToast}
          onGoToMoves={() => switchTab('moves')}
        />

        {/* Deck de Análise v2 (Fase 5) — overlay sobre a Home */}
        <AnalysisDeck
          open={deckOpen}
          onClose={() => setDeckOpen(false)}
          month={month}
          data={data}
          transactions={transactions}
          accounts={accounts}
          physicalAssets={physicalAssets}
              investmentPositions={investmentPositions}
          goals={goals}
          onOpenCashFlow={() => {
            setDeckOpen(false);
            setCashFlowOpen(true);
          }}
        />

        {/* Fluxo de Caixa v2 (Fase 5) — overlay sobre a Home */}
        <CashFlowV2
          open={cashFlowOpen}
          onClose={() => setCashFlowOpen(false)}
          month={month}
          data={data}
          accounts={accounts}
        />

        {/* Perfil + Configurações v2 (Fase 6) — overlay sobre a Home */}
        <ProfileV2
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          initialView={profileInitialView}
          onInitialViewConsumed={() => setProfileInitialView(null)}
          photoUrl={photoUrl}
          onPhotoChange={savePhoto}
          profile={profile}
          onProfileChange={saveProfile}
          prefs={prefs}
          onPrefsChange={updatePrefs}
          onToast={showToast}
        />

        {/* Busca v2 (Fase 6) — overlay sobre a Home */}
        <SearchV2
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          month={month}
          transactions={transactions}
          cards={cards}
          onOpenCards={() => openCards()}
          onOpenParcels={() => setParcelsOpen(true)}
          onOpenFixed={() => setFixedOpen(true)}
          onOpenCashFlow={() => setCashFlowOpen(true)}
        />

        {/* Categorias com metas v2 (Fase 7) — overlay sobre a Home */}
        <CategoriesV2
          open={categoriesOpen}
          onClose={() => setCategoriesOpen(false)}
          month={month}
          data={data}
          goals={goals}
          onRefresh={refresh}
          onToast={showToast}
        />

        {/* Patrimônio / Investimentos v2 (Fase 7) — overlay sobre a Home */}
        <WealthV2
          open={wealthOpen}
          onClose={() => setWealthOpen(false)}
          accounts={accounts}
          physicalAssets={physicalAssets}
              investmentPositions={investmentPositions}
          dataLoading={loading}
          dataError={!!loadError && !data}
          onRefresh={refresh}
          onToast={showToast}
          onOpenCards={() => {
            setWealthOpen(false);
            openCards();
          }}
          onOpenAddAccount={() => setAddAccountOpen(true)}
        />

        {/* Sheet "Nova movimentação" (item 8 / Tarefa 3) — filha DIRETA do
            `.v2.device`, como a `#sheet-add` da prévia e o sheet Mais:
            scrim (z-40) + sheet (z-41) acima da tabbar (z-26) e da
            topbar (z-24). Dentro do `.screen` a sheet ficava abaixo
            da tabbar e os botões do rodapé sumiam atrás dela. */}
        <AddTransactionSheet
          open={addOpen}
          month={month}
          cards={cards}
          accounts={accounts}
          transactions={transactions}
          hints={hints}
          onClose={() => setAddOpen(false)}
          onCreated={handleTransactionCreated}
          onOpenCards={() => openCards()}
          onOpenAddAccount={() => {
            returnToAddRef.current = true;
            setAddAccountOpen(true);
          }}
          onToast={showToast}
        />

        {/* Sheet "Nova conta" (rodada 3) — também filha direta do device. */}
        <AddAccountSheet
          open={addAccountOpen}
          onClose={() => {
            setAddAccountOpen(false);
            returnToAddRef.current = false;
          }}
          onCreated={handleAccountCreated}
          onToast={showToast}
        />

        {/* Sheet Mais v2 (Fase 6) — mais translúcida que as outras folhas */}
        <Scrim open={maisOpen} onClick={maisClose} />
        <Sheet
          open={maisOpen}
          keepMounted
          className="sheet-mais"
          ariaLabel="Mais"
          sheetRef={maisSheetRef}
          onPointerDown={onMaisPointerDown}
          onPointerMove={onMaisPointerMove}
          onPointerUp={onMaisPointerUp}
          onPointerCancel={onMaisPointerUp}
          style={
            maisDy
              ? { transform: `translateY(${maisDy}px)`, transition: 'none' }
              : undefined
          }
        >
          <div className="grab" />
          <h3>Mais</h3>
          <p className="sub">Atalhos da sua conta.</p>
          <button
            type="button"
            className="sheet-row"
            onClick={() => {
              maisClose();
              openProfile('settings');
            }}
          >
            <span className="ic">
              <svg
                width="27"
                height="27"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5A6.8 6.8 0 0 1 12 3.5Z" />
              </svg>
            </span>
            <span className="grow">
              <span className="t1">Tema</span>
              <br />
              <span className="t2">Aparência do app</span>
            </span>
            <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
          </button>
          <button
            type="button"
            className="sheet-row"
            onClick={() => {
              maisClose();
              openProfile('profile');
            }}
          >
            <span className="ic">
              <svg
                width="27"
                height="27"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="8" r="3.8" />
                <path d="M4.8 20a7.4 7.4 0 0 1 14.4 0" />
              </svg>
            </span>
            <span className="grow">
              <span className="t1">Perfil</span>
              <br />
              <span className="t2">Sua conta e plano</span>
            </span>
            <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
          </button>
          <button
            type="button"
            className="sheet-row"
            onClick={() => {
              maisClose();
              openProfile('settings');
            }}
          >
            <span className="ic">
              <svg
                width="27"
                height="27"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="3.2" />
                <path d="M12 3.2v2.6M12 18.2v2.6M3.2 12h2.6M18.2 12h2.6M5.8 5.8l1.8 1.8M16.4 16.4l1.8 1.8M18.2 5.8l-1.8 1.8M7.6 16.4l-1.8 1.8" />
              </svg>
            </span>
            <span className="grow">
              <span className="t1">Configurações</span>
              <br />
              <span className="t2">Preferências do app</span>
            </span>
            <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
          </button>
        </Sheet>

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
            <div className="bg-layer bg-brand on" />
            <div className="v2-splash-inner">
              <span
                className="v2-splash-logo"
                dangerouslySetInnerHTML={{ __html: SETTLE_LOGO_CREME_SVG }}
              />
              <span className="v2-splash-tagline">Suas contas, resolvidas.</span>
            </div>
          </div>
        )}

        {/* Onboarding do primeiro acesso (Tarefa 2): antes da Home, só
            quando o perfil está incompleto (sem nome, sem sobrenome ou
            sem e-mail) ou sem senha definida. A etapa da senha é
            obrigatória quando não há senha — sem ela, não entra. */}
        <OnboardingV2
          open={showOnboarding}
          hasPassword={hasPassword}
          onSave={saveOnboarding}
          onSetPassword={setOnboardingPassword}
          onToast={showToast}
        />
      </div>
    </div>
  );
}
