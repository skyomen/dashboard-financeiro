'use client';

/**
 * Cartões da versão 2 — Fase 3 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-cards
 * + sheet-addcard + sheet-manualcard + sheet-pluggy + sheet-card):
 * overlay full-screen translúcido sobre a Home (zoom a partir do ícone,
 * X no canto superior esquerdo), integração Pluggy "N de 5" (barras
 * verdes para as conexões usadas, vazias para o resto, sem listar
 * conexões), lista de cartões com skin/limite/consumido, detalhe do
 * cartão em sheet e anel de limite total (consumido × disponível de
 * todos os cartões) no lugar onde ficava o antigo mini-mapa de caixas
 * (removido em 2026-12-11 por decisão do Meykson).
 *
 * Rodada 3.7 (tarefas 4–6): cartão CONECTADO não tem edição manual de
 * fechamento/vencimento (vem do banco), mostra Limite total + Limite
 * ajustado + consumido + disponível, banco identificado com cor/logo
 * automáticos e layout sem quebra bagunçada. Cartão manual continua
 * editável. Lista, detalhe, anel e Home leem os mesmos números via
 * cardLimitView (limite efetivo = ajustado quando existe).
 *
 * Rodada 3.8 (tarefas 1–2): Ultravioleta com skin roxo escuro
 * degradê (fiel ao físico, não preto) e card da lista redesenhado
 * (.card-tile): cabeçalho com mini/skin + nome + consumido, barra de
 * uso, grade Limite total / Fecha / Vence e rodapé de conexão
 * ("Conectado via Open Finance" e última sincronização, uma linha
 * cada). Nada essencial trunca em 390px; o ciclo não divide mais a
 * linha com o valor. Home mantém a linha compacta (.ccard) com a
 * mesma skin/logo.
 *
 * Zero dados fictícios: cartões de GET /api/cards, fatura/consumo do mês
 * de GET /api/dashboard (summary.cards), conexões de GET /api/pluggy/items
 * (só o número de ativas; "3 de 5" da prévia era mock e some). Sem
 * cartões, estado vazio honesto. O 3º valor do carrossel ("Saldo
 * previsto") continua fora — só Total a pagar e Saldo em contas.
 * Logos de banco/bandeira continuam como texto (nada de data-URIs).
 *
 * Rodada 3.9 (tarefa 2): cartão conectado gravado antes da migração
 * das colunas de limite (total/ajustado/consumido/disponível nulos)
 * dispara UMA atualização automática ao abrir Cartões — qualquer
 * campo novo ausente conta, não só limite zerado. Enquanto o sync
 * não conclui, a UI diz "atualizando…"/"ainda não sincronizado",
 * nunca "não informado pelo banco" (o banco informou; o app ainda
 * não gravou). Essa frase só aparece depois de um sync concluído
 * nesta sessão com os campos ainda ausentes, uma vez por contexto
 * (tile: só na célula do limite; detalhe: só na linha do limite).
 * Falha do sync automático não é mais silenciosa nem bloqueia a
 * sessão: reabrir Cartões tenta de novo uma vez, e o botão
 * Sincronizar do detalhe resolve na hora. Disponível aparece no
 * tile, no detalhe e no anel, sempre do mesmo cardLimitView.
 *
 * Sync por cartão: o cartão gerado pelo sync tem id = pluggyId da conta
 * de origem (ver src/lib/pluggy/sync.ts); a conta (GET /api/accounts)
 * dá o itemId da conexão → POST /api/pluggy/sync { itemId } atualiza o
 * lastSyncAt do item. Cartão manual não tem conta Pluggy: mostra
 * "atualizado manualmente", sem botão de sync.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cycleRange, formatCycleRange } from '@/lib/billing';
import { currentMonthKey, formatBRL, monthLabel, monthShort } from '@/lib/month';
import type { AccountSummary, Card } from '@/lib/types';
import { createCard,
  fetchCards,
  fetchPluggyItems,
  syncPluggyItem,
  updateCard,
  type DashboardResponse,
  type PluggyItem, friendlyError, isFriendlyErrorMessage } from '@/lib/v2/api';
import PluggyConnectLauncher from '@/components/PluggyConnectLauncher';
import { OpenFinanceLogo, OpenFinanceSymbol } from './OpenFinanceLogo';
import { BankMark, brandLogo, cardPresentation } from './cardLogos';
import {
  cardLimitView,
  connectedCardNeedsLimitSync,
  connectedLimitState,
  type ConnectedLimitState,
} from '@/lib/card-limits';
import { IconCheck, IconClose } from './icons';
import { parseBRLInput } from '@/lib/money';
import { connectionNeedsAutoSync } from '@/lib/v2/auto-sync';
import MoneyInput from './MoneyInput';
import { Scrim, Sheet } from './Sheet';
import { LoadingValue, SkeletonLine } from './LoadingValue';

export interface CardsV2Props {
  open: boolean;
  onClose: () => void;
  /** Id do cartão cujo detalhe deve abrir junto (vindo da Home). */
  initialCardId: string | null;
  onInitialCardConsumed: () => void;
  month: string;
  data: DashboardResponse | null;
  accounts: AccountSummary[];
  /** Bootstrap do shell ainda não chegou (inicial/troca de mês). */
  dataLoading?: boolean;
  /** Bootstrap falhou sem dado: valores da fatura viram "—". */
  dataError?: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  /** Auto-sync do shell em andamento (§8.15): não sincronizar em
   *  paralelo o mesmo item; ao concluir (versão muda), recarrega a
   *  lista para limites/última sincronização refletirem o sync. */
  autoSyncing?: boolean;
  autoSyncVersion?: number;
  /** Conexões do bootstrap do shell (§8.17): semeia a lista na
   * abertura — Cartões não espera rede para mostrar o que o app já
   * sabe; a revalidação corre em segundo plano. */
  connections?: { itemId: string; status: string; lastSyncAt?: string | null }[];
}

/** Limite de conexões do Meu Pluggy (o "de 5" da prévia). */
const PLUGGY_LIMIT = 5;

// Rótulos só de cor (rodada 3, tarefa 9): sem nomes de bancos. Os
// valores internos dos gradientes não mudam.
const GRADIENT_OPTIONS: { value: Card['gradient']; label: string }[] = [
  { value: 'default', label: 'Padrão' },
  { value: 'nubank', label: 'Roxo' },
  { value: 'btg', label: 'Azul-escuro' },
  { value: 'xp', label: 'Preto' },
  { value: 'itau', label: 'Azul' },
];

function dateBR(iso: string): string {
  const [, m, d] = iso.split('-');
  if (!m || !d) return iso;
  return `${Number(d)} de ${monthShort(`2026-${m}`).toLowerCase()}`;
}

/** "agora mesmo" / "há 12 min" / "há 3 h" / "12 de dez". */
function formatLastSync(iso?: string | null): string {
  if (!iso) return 'nunca sincronizado';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'nunca sincronizado';
  const diffMin = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (diffMin < 1) return 'agora mesmo';
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH} h`;
  return dateBR(new Date(iso).toISOString().slice(0, 10));
}

/**
 * Rótulo do ciclo em uma linha. Conectado sem fechamento informado:
 * diz isso com honestidade, sem inventar dia. Manual sempre tem os
 * dois dias (cadastro exige).
 */
function cycleLabel(card: Card, connected: boolean): string {
  const closeKnown = card.closeDay > 0 && card.closeDayKnown !== false;
  if (closeKnown && card.dueDay > 0) return `Fecha ${card.closeDay} · vence ${card.dueDay}`;
  if (card.dueDay > 0)
    return connected
      ? `Vence ${card.dueDay} · fechamento não informado`
      : `Vence ${card.dueDay}`;
  if (closeKnown) return `Fecha ${card.closeDay} · vencimento não informado`;
  return connected ? 'Ciclo não informado pelo banco' : 'Ciclo a definir';
}

type SheetId = 'add' | 'manual' | 'pluggy' | null;

/**
 * Anel de limite total dos cartões (substitui o mini-mapa de caixas).
 *
 * Definições — as mesmas da lista/detalhe/Home, via cardLimitView:
 * - limite total = soma do limite EFETIVO de cada cartão (o "Limite
 *   ajustado" quando o cliente personalizou o teto — é o teto real de
 *   uso e o valor com o qual consumido+disponível fecham; decisão do
 *   Meykson na tarefa 4), senão o limite total do banco/manual;
 * - consumido = consumido real do banco no conectado; fatura do mês
 *   no manual. Cartão sem limite informado não esconde o consumo:
 *   entra pelo consumido/fatura e é sinalizado na nota abaixo do anel;
 * - disponível = limite − consumido, exibido como é: se o consumido
 *   passar do limite informado (só acontece pelo consumo sem limite,
 *   já que o pct da lista trava em 100), o disponível aparece
 *   negativo, o anel fica cheio e o percentual passa de 100 — o
 *   número não é maquiado para zero;
 * - sem limite total (nenhum cartão ou nenhum limite informado) não
 *   há percentual: o centro mostra "—" (ou 0% no estado vazio sem
 *   cartões, onde tudo é zero de verdade).
 */
function LimitRing({
  cardsCount,
  totalLimit,
  totalUsed,
  usedNoLimit,
  dataReady,
  limitSyncPending = false,
  loading = false,
  syncing = false,
}: {
  cardsCount: number;
  totalLimit: number;
  totalUsed: number;
  usedNoLimit: number;
  /** summary.cards do mês já chegou (senão o consumido é desconhecido). */
  dataReady: boolean;
  /** Cartão conectado ainda sem limites gravados, sync a caminho/falho. */
  limitSyncPending?: boolean;
  /** §8.10: valores ainda não chegaram — skeleton, nunca zero/—. */
  loading?: boolean;
  /** Sincronizando com valores conhecidos: brilho sobre os números. */
  syncing?: boolean;
}) {
  const available = totalLimit - totalUsed;
  const hasLimit = totalLimit > 0;
  const pct = hasLimit ? Math.round((totalUsed / totalLimit) * 100) : null;
  const fraction = hasLimit ? Math.min(1, totalUsed / totalLimit) : totalUsed > 0 ? 1 : 0;
  const R = 54;
  const CIRC = 2 * Math.PI * R;
  const centerMain = !dataReady && cardsCount > 0 ? '—' : pct !== null ? `${pct}%` : cardsCount === 0 ? '0%' : '—';
  const centerSub = loading
    ? 'atualizando'
    : !dataReady && cardsCount > 0
      ? 'aguardando dados'
      : pct !== null || cardsCount === 0
        ? 'consumido'
        : limitSyncPending
          ? 'atualizando limites'
          : 'sem limite informado';
  const money = (v: number) => (
    <LoadingValue loading={loading} syncing={syncing} width="4.6em" className="lv-val">
      {!dataReady && cardsCount > 0 ? '—' : formatBRL(v)}
    </LoadingValue>
  );
  const note = loading
    ? null
    : cardsCount === 0
      ? 'Adicione ou conecte um cartão para acompanhar seu limite aqui.'
      : !dataReady
        ? 'Aguardando os dados do mês para calcular o consumo.'
        : limitSyncPending && !hasLimit
          ? 'Atualizando os limites dos cartões conectados…'
          : !hasLimit && totalUsed === 0
            ? 'Informe o limite dos seus cartões para acompanhar o consumo aqui.'
            : usedNoLimit > 0 || available < 0
              ? [
                  usedNoLimit > 0
                    ? limitSyncPending
                      ? `Inclui ${formatBRL(usedNoLimit)} de cartão com limite ainda não sincronizado.`
                      : `Inclui ${formatBRL(usedNoLimit)} de cartão sem limite informado.`
                    : null,
                  available < 0 ? 'Consumido acima do limite informado.' : null,
                ]
                  .filter(Boolean)
                  .join(' ')
              : null;
  return (
    <div className="card limit-ring-card" data-testid="limit-ring">
      <div className="limit-ring-head">
        <p className="limit-ring-title">Limite dos cartões</p>
        <p className="limit-ring-count">
          <LoadingValue loading={loading && cardsCount === 0} width="4.2em">
            {cardsCount === 0 ? 'nenhum cartão' : cardsCount === 1 ? '1 cartão' : `${cardsCount} cartões`}
          </LoadingValue>
        </p>
      </div>
      <div className="limit-ring-body">
        <div className="limit-ring-wrap" role="img" aria-label={
          loading
            ? 'Carregando os limites dos cartões'
            : pct !== null
            ? `Limite total ${formatBRL(totalLimit)}, consumido ${formatBRL(totalUsed)} (${pct}%), disponível ${formatBRL(available)}`
            : `Limite total ${formatBRL(totalLimit)}, consumido ${formatBRL(totalUsed)}`
        }>
          <svg viewBox="0 0 132 132" className="limit-ring-svg" aria-hidden>
            <defs>
              <linearGradient id="limit-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#6ea8ff" />
                <stop offset="100%" stopColor="#a78bfa" />
              </linearGradient>
            </defs>
            <circle className="limit-ring-track" cx="66" cy="66" r={R} />
            <circle
              className={`limit-ring-arc${loading ? ' lv-ring-arc' : ''}`}
              cx="66"
              cy="66"
              r={R}
              strokeDasharray={CIRC}
              strokeDashoffset={CIRC * (1 - (loading ? 0.25 : fraction))}
            />
          </svg>
          <div className="limit-ring-center">
            <span className="limit-ring-pct">
              <LoadingValue loading={loading} syncing={syncing} width="2em" className="lv-val">
                {centerMain}
              </LoadingValue>
            </span>
            <span className="limit-ring-pct-sub">{centerSub}</span>
          </div>
        </div>
        <div className="limit-ring-legend">
          <div className="limit-ring-row">
            <span className="limit-ring-dot used" aria-hidden />
            <span className="limit-ring-kv">
              <span className="limit-ring-label">Consumido</span>
              <strong>{money(totalUsed)}</strong>
            </span>
          </div>
          <div className="limit-ring-row">
            <span className="limit-ring-dot avail" aria-hidden />
            <span className="limit-ring-kv">
              <span className="limit-ring-label">Disponível</span>
              <strong className={dataReady && available < 0 ? 'limit-ring-neg' : undefined}>
                {money(available)}
              </strong>
            </span>
          </div>
          <div className="limit-ring-row total">
            <span className="limit-ring-dot total" aria-hidden />
            <span className="limit-ring-kv">
              <span className="limit-ring-label">Limite total</span>
              <strong>{money(totalLimit)}</strong>
            </span>
          </div>
        </div>
      </div>
      {note && <p className="limit-ring-note">{note}</p>}
    </div>
  );
}

export default function CardsV2(props: CardsV2Props) {
  const { open, onClose, initialCardId, onInitialCardConsumed, month, data, accounts, dataLoading = false, dataError = false, onRefresh, onToast, autoSyncing = false, autoSyncVersion = 0, connections = [] } =
    props;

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

  /* ── Dados ──
     §8.17: abre com o que o bootstrap já trouxe (cartões + conexões
     do shell) — antes cada abertura disparava /api/cards (6
     consultas) + /api/pluggy/items e a tela esperava a rede com
     skeleton, mesmo com o dado já conhecido. A revalidação corre
     em segundo plano só quando a última passou de 45s (ou forçada
     após sync/edição/conexão nova); falha em segundo plano mantém
     o dado conhecido, sem trocar a tela por erro. */
  const [cards, setCards] = useState<Card[]>([]);
  const [items, setItems] = useState<PluggyItem[]>([]);
  const [loadingCards, setLoadingCards] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const lastLoadAtRef = useRef(0);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const seededRef = useRef(false);

  // Semeia/atualiza do bootstrap enquanto nenhuma busca própria
  // concluiu nesta abertura (depois dela, a lista própria manda).
  useEffect(() => {
    if (seededRef.current) return;
    if (data?.cards) setCards(data.cards);
    if (connections.length > 0) {
      setItems(
        connections.map((c) => ({
          id: c.itemId,
          itemId: c.itemId,
          status: c.status,
          lastSyncAt: c.lastSyncAt ?? null,
        })),
      );
    }
  }, [data, connections]);

  const loadAll = useCallback(async (force = false) => {
    if (loadInFlightRef.current) return loadInFlightRef.current;
    if (!force && Date.now() - lastLoadAtRef.current < 45_000) return;
    const run = (async () => {
      setLoadingCards(true);
      try {
        // Sequencial, não paralelo (§8.16): com connection_limit=1 os
        // dois pedidos só disputam a fila do pool (risco de P2024) —
        // o servidor serializa de qualquer jeito.
        const cs = await fetchCards();
        const its = await fetchPluggyItems();
        seededRef.current = true;
        lastLoadAtRef.current = Date.now();
        setCards(cs);
        setItems(its);
        setLoadError(null);
      } catch (err) {
        // Com dado conhecido na tela, erro de revalidação não apaga
        // nada; sem dado nenhum, mostra o erro honesto.
        setCards((prev) => {
          if (prev.length === 0) {
            setLoadError(friendlyError(err, 'Falha ao carregar os cartões.'));
          }
          return prev;
        });
      } finally {
        setLoadingCards(false);
        loadInFlightRef.current = null;
      }
    })();
    loadInFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    if (visible) void loadAll();
  }, [visible, loadAll]);

  // Auto-sync do shell concluiu com Cartões aberto (§8.15): a lista
  // (limites, última sincronização) recarrega para refletir o sync —
  // a fatura já vem fresca pelo bootstrap do shell.
  const autoSyncVersionRef = useRef(autoSyncVersion);
  useEffect(() => {
    if (autoSyncVersion === autoSyncVersionRef.current) return;
    autoSyncVersionRef.current = autoSyncVersion;
    if (visible) void loadAll(true);
  }, [autoSyncVersion, visible, loadAll]);

  const invoiceByCard = useMemo(
    () => new Map((data?.summary?.cards ?? []).map((i) => [i.cardId, i])),
    [data],
  );
  /** Conta Pluggy de origem do cartão (id do cartão = pluggyId da conta). */
  const accountByCardId = useMemo(() => {
    const m = new Map<string, AccountSummary>();
    for (const a of accounts) if (a.pluggyId) m.set(a.pluggyId, a);
    return m;
  }, [accounts]);
  // Totais do anel de limite: mesma visão da lista/detalhe/Home
  // (cardLimitView — limite efetivo = ajustado quando existe).
  const limitTotals = useMemo(() => {
    let totalLimit = 0;
    let totalUsed = 0;
    let usedNoLimit = 0;
    for (const card of cards) {
      const inv = invoiceByCard.get(card.id);
      const account = accountByCardId.get(card.id);
      const view = cardLimitView({
        limit: card.limit,
        totalLimit: card.totalLimit,
        adjustedLimit: card.adjustedLimit,
        usedLimit: card.usedLimit,
        availableLimit: card.availableLimit,
        connectedBalance: account?.balance,
        invoiceTotal: inv?.invoiceTotal,
      });
      if (view.hasLimit) {
        totalLimit += view.limit;
        totalUsed += view.used;
      } else if (view.used > 0) {
        usedNoLimit += view.used;
        totalUsed += view.used;
      }
    }
    return { totalLimit, totalUsed, usedNoLimit };
  }, [cards, invoiceByCard, accountByCardId]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.itemId, i])), [items]);
  const activeItems = useMemo(() => items.filter((i) => i.status === 'ACTIVE'), [items]);
  const pluggyUsed = Math.min(activeItems.length, PLUGGY_LIMIT);

  /* ── Sheets ── */
  const [sheet, setSheet] = useState<SheetId>(null);
  const [selected, setSelected] = useState<Card | null>(null);
  // Último cartão aberto: o detalhe não esvazia durante a saída.
  const lastSelectedRef = useRef<Card | null>(null);
  if (selected) lastSelectedRef.current = selected;
  // Detalhe lê o cartão FRESCO da lista: se o sync (automático ou
  // manual) concluir com o detalhe aberto, limites/ciclo atualizam
  // na hora — antes ele ficava com o objeto capturado no clique.
  const detailCard = selected
    ? cards.find((c) => c.id === selected.id) ?? selected
    : lastSelectedRef.current;
  const closeSheets = useCallback(() => {
    setSheet(null);
    setSelected(null);
  }, []);

  // Abrir a partir da Home num cartão específico (openCardFromHome da prévia).
  useEffect(() => {
    if (visible && initialCardId && cards.length > 0) {
      const c = cards.find((x) => x.id === initialCardId);
      if (c) setSelected(c);
      onInitialCardConsumed();
    }
  }, [visible, initialCardId, cards, onInitialCardConsumed]);

  // Fechar os sheets ao fechar o overlay.
  useEffect(() => {
    if (!open) closeSheets();
  }, [open, closeSheets]);

  /* ── Sync por cartão ── */
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncedId, setSyncedId] = useState<string | null>(null);
  // Estado do sync de limites por conexão nesta sessão (rodada 3.9
  // tarefa 2): é o que separa "ainda não sincronizado" de "o banco
  // não informou" na UI. 'done' = sync concluiu nesta sessão.
  const [limitSync, setLimitSync] = useState<
    Record<string, 'syncing' | 'failed' | 'done'>
  >({});
  const syncedTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (syncedTimer.current) window.clearTimeout(syncedTimer.current);
    },
    [],
  );

  const handleSync = useCallback(
    async (
      card: Card,
      silent = false,
      notifyFailure = false,
    ): Promise<boolean> => {
      const itemId = accountByCardId.get(card.id)?.itemId;
      if (!itemId || syncingId) return false;
      setSyncingId(card.id);
      setLimitSync((prev) => ({ ...prev, [itemId]: 'syncing' }));
      try {
        const res = await syncPluggyItem(itemId);
        if (!res.ok)
          throw new Error(
            isFriendlyErrorMessage(res.error ?? '') ? res.error! : 'Falha na sincronização.',
          );
        setSyncedId(card.id);
        if (syncedTimer.current) window.clearTimeout(syncedTimer.current);
        syncedTimer.current = window.setTimeout(() => setSyncedId(null), 2200);
        // Sequencial (§8.16): lista e bootstrap um de cada vez na
        // conexão única, sem disputar a fila do pool.
        await loadAll(true);
        await onRefresh();
        setLimitSync((prev) => ({ ...prev, [itemId]: 'done' }));
        if (!silent) {
          onToast(
            res.investments === null
              ? 'Cartão sincronizado, mas não foi possível atualizar os investimentos.'
              : 'Cartão sincronizado.',
          );
        }
        return true;
      } catch (err) {
        // Falha nunca é silenciosa no estado: a UI passa a dizer
        // "ainda não sincronizado" (não "não informado pelo banco")
        // e reabrir Cartões tenta de novo. Toast só no manual.
        setLimitSync((prev) => ({ ...prev, [itemId]: 'failed' }));
        if (!silent || notifyFailure)
          onToast(
            notifyFailure
              ? 'Não consegui sincronizar agora — mostrando a última atualização.'
              : friendlyError(err, 'Falha na sincronização.'),
          );
        return false;
      } finally {
        setSyncingId(null);
      }
    },
    [accountByCardId, syncingId, loadAll, onRefresh, onToast],
  );

  // Estado honesto dos limites de um cartão conectado (ver
  // connectedLimitState): sem sync concluído nesta sessão, campo
  // ausente é "ainda não sincronizado", nunca culpa do banco.
  const limitStateFor = useCallback(
    (card: Card, account?: AccountSummary): ConnectedLimitState => {
      const needsSync = connectedCardNeedsLimitSync(card);
      if (!account?.itemId) return needsSync ? 'not-informed' : 'known';
      const st = limitSync[account.itemId];
      return connectedLimitState({
        needsSync,
        syncing: st === 'syncing' || syncingId === card.id,
        syncFailed: st === 'failed',
        syncedThisSession: st === 'done',
      });
    },
    [limitSync, syncingId],
  );

  // Auto-sync ao abrir Cartões, UMA vez por abertura e sem polling:
  // (a) cartão conectado gravado antes da migração das colunas de
  // limite (ou com campo novo ausente) — sync concluído nesta sessão
  // não repete por esse motivo; (b) §8.15, conexão sem sincronizar
  // há 15 min ou mais — a fatura atual tem que bater com o banco,
  // sem reconectar nem tocar no botão. Falha não bloqueia a sessão:
  // fechar e reabrir Cartões tenta de novo uma vez — antes, o item
  // ficava marcado como tentado para sempre (este componente nunca
  // desmonta) e a falha silenciosa deixava o "não informado"
  // indevido na tela. No caso (b) a falha avisa: número velho não
  // se apresenta como atual.
  const autoAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!visible) autoAttemptedRef.current.clear();
  }, [visible]);
  useEffect(() => {
    // Shell sincronizando (§8.15): espera — nunca dois syncs do mesmo
    // item em paralelo. Quando ele concluir, os itens recarregam e
    // este efeito reavalia com o lastSyncAt fresco.
    if (!visible || syncingId || autoSyncing) return;
    const now = Date.now();
    const target = cards
      .map((c) => {
        const account = accountByCardId.get(c.id);
        const item = account?.itemId ? itemById.get(account.itemId) : undefined;
        if (!account?.itemId || !item) return null;
        if (autoAttemptedRef.current.has(account.itemId)) return null;
        // §8.15: conexão sem sync há 15 min+ sincroniza ao abrir
        // Cartões (a fatura tem que bater com o banco), além do caso
        // antigo de limite ainda não gravado. Limite já tentado nesta
        // sessão não repete; desatualização por tempo, sim, uma vez
        // por abertura.
        const stale = connectionNeedsAutoSync(item, now);
        const needsLimit =
          connectedCardNeedsLimitSync(c) &&
          limitSync[account.itemId] !== 'done';
        return stale || needsLimit ? { card: c, itemId: account.itemId, stale } : null;
      })
      .find(Boolean);
    if (target) {
      autoAttemptedRef.current.add(target.itemId);
      void handleSync(target.card, true, target.stale);
    }
  }, [
    visible,
    cards,
    accountByCardId,
    itemById,
    syncingId,
    autoSyncing,
    handleSync,
    limitSync,
  ]);

  /* ── Detalhe: edição de fechamento/vencimento (só cartão manual) ── */
  const [editClose, setEditClose] = useState('');
  const [editDue, setEditDue] = useState('');
  const [savingCycle, setSavingCycle] = useState(false);
  useEffect(() => {
    if (selected) {
      setEditClose(selected.closeDay ? String(selected.closeDay) : '');
      setEditDue(selected.dueDay ? String(selected.dueDay) : '');
    }
  }, [selected]);

  const saveCycle = async () => {
    if (!selected || savingCycle) return;
    const closeDay = Number(editClose);
    const dueDay = Number(editDue);
    if (!Number.isInteger(closeDay) || closeDay < 1 || closeDay > 31) {
      onToast('O dia de fechamento precisa ser de 1 a 31.');
      return;
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      onToast('O dia de vencimento precisa ser de 1 a 31.');
      return;
    }
    setSavingCycle(true);
    try {
      const updated = await updateCard(selected.id, { closeDay, dueDay });
      setSelected(updated);
      onToast('Ciclo do cartão atualizado.');
      void (async () => { await loadAll(true); await onRefresh(); })();
    } catch (err) {
      onToast(friendlyError(err, 'Falha ao salvar o ciclo.'));
    } finally {
      setSavingCycle(false);
    }
  };

  /* ── Add manual ── */
  const [mcName, setMcName] = useState('');
  const [mcLast4, setMcLast4] = useState('');
  const [mcLimit, setMcLimit] = useState('');
  const [mcClose, setMcClose] = useState('');
  const [mcDue, setMcDue] = useState('');
  const [mcGradient, setMcGradient] = useState<Card['gradient']>('default');
  const [savingManual, setSavingManual] = useState(false);

  const saveManualCard = async () => {
    if (savingManual) return;
    const name = mcName.trim();
    if (!name) {
      onToast('Dê um nome ao cartão');
      return;
    }
    const limit = parseBRLInput(mcLimit);
    if (!Number.isFinite(limit) || limit <= 0) {
      onToast('Informe o limite do cartão');
      return;
    }
    const last4 = mcLast4.replace(/\D/g, '').slice(0, 4);
    const closeDay = mcClose.trim() === '' ? 1 : Number(mcClose);
    const dueDay = mcDue.trim() === '' ? 8 : Number(mcDue);
    if (!Number.isInteger(closeDay) || closeDay < 1 || closeDay > 31) {
      onToast('O dia de fechamento precisa ser de 1 a 31.');
      return;
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      onToast('O dia de vencimento precisa ser de 1 a 31.');
      return;
    }
    setSavingManual(true);
    try {
      await createCard({ name, last4, limit, closeDay, dueDay, gradient: mcGradient });
      setMcName('');
      setMcLast4('');
      setMcLimit('');
      setMcClose('');
      setMcDue('');
      setMcGradient('default');
      setSheet(null);
      onToast('Cartão adicionado.');
      void (async () => { await loadAll(true); await onRefresh(); })();
    } catch (err) {
      onToast(friendlyError(err, 'Falha ao adicionar o cartão.'));
    } finally {
      setSavingManual(false);
    }
  };

  if (!visible) return null;

  const sheetOpen = sheet !== null || selected !== null;

  return (
    <div
      className={`overlay ov-cards open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}
    >
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
        <div className="topbar">
          <span className="tb-blur tb-l3" />
          <span className="tb-blur tb-l4" />
          <span className="tb-blur tb-l5" />
          <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar Cartões">
            <IconClose />
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" className="pill-btn" onClick={() => setSheet('add')}>
            + Adicionar cartão
          </button>
        </div>

        <div className="scroll no-nav">
          <h2 className="screen-title">Cartões</h2>

          {/* ── Conexões: contador "N de 5" + barras,
              sem listar conexões e sem frase explicativa ── */}
          <div className="card" style={{ marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span className="of-tile" aria-hidden>
                <OpenFinanceLogo height={18} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <p style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>
                    Conexões
                  </p>
                  <p style={{ fontSize: 21, fontWeight: 800, whiteSpace: 'nowrap' }}>
                    <LoadingValue loading={loadingCards && items.length === 0} width="3.2em">
                      {activeItems.length} de {PLUGGY_LIMIT}
                    </LoadingValue>
                  </p>
                </div>
                <div className="of-bars" aria-hidden="true">
                  {Array.from({ length: PLUGGY_LIMIT }, (_, i) => (
                    <i key={i} className={i < pluggyUsed ? 'used' : ''} />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <p className="kicker" style={{ margin: '22px 2px 10px' }}>
            MEUS CARTÕES
          </p>

          {loadingCards && cards.length === 0 && !loadError ? (
            <div className="card" aria-hidden>
              <SkeletonLine width="58%" height={16} />
              <SkeletonLine width="86%" />
              <SkeletonLine width="72%" />
            </div>
          ) : loadError ? (
            <div className="card">
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                Não foi possível carregar os cartões.
              </p>
              <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => void loadAll(true)}>
                Tentar de novo
              </button>
            </div>
          ) : cards.length === 0 ? (
            <div className="card">
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                Nenhum cartão cadastrado ainda. Conecte um banco via Open Finance ou cadastre um cartão
                manualmente — ele aparece aqui com limite, fatura e ciclo.
              </p>
              <button
                type="button"
                className="cta"
                style={{ width: '100%', marginTop: 14 }}
                onClick={() => setSheet('add')}
              >
                Adicionar cartão
              </button>
            </div>
          ) : (
            cards.map((card) => {
              const inv = invoiceByCard.get(card.id);
              const account = accountByCardId.get(card.id);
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
              const item = account?.itemId ? itemById.get(account.itemId) : undefined;
              const closeKnown = card.closeDay > 0 && card.closeDayKnown !== false;
              const dueKnown = card.dueDay > 0;
              // Limite da grade: total do banco quando existe (ajustado
              // vira sublinha); só ajustado → ele é o limite exibido,
              // rotulado como ajustado; manual → o limite cadastrado.
              // Sem limite gravado: UMA mensagem honesta, pelo estado
              // do sync — "atualizando…"/"ainda não sincronizado"
              // enquanto não houve sync concluído nesta sessão;
              // "não informado pelo banco" só depois dele (rodada
              // 3.9 tarefa 2). Nenhum número inventado.
              const limitState = pres.connected
                ? limitStateFor(card, account)
                : 'known';
              const limitAbsentText =
                limitState === 'pending' || limitState === 'syncing'
                  ? 'atualizando…'
                  : limitState === 'failed'
                    ? 'ainda não sincronizado'
                    : pres.connected
                      ? 'não informado pelo banco'
                      : 'não informado';
              const limitCell = view.totalLimit
                ? { label: 'Limite total', value: formatBRL(view.totalLimit), muted: false }
                : view.adjustedLimit
                  ? { label: 'Limite ajustado', value: formatBRL(view.adjustedLimit), muted: false }
                  : view.hasLimit && limitState === 'known'
                    ? { label: 'Limite total', value: formatBRL(view.limit), muted: false }
                    : view.hasLimit
                      ? // Efetivo gravado, total/ajustado ainda não:
                        // mostra o número que existe, sem rotulá-lo
                        // de total do banco.
                        { label: 'Limite', value: formatBRL(view.limit), muted: false }
                      : {
                          label: 'Limite total',
                          value: limitAbsentText,
                          muted: true,
                        };
              const cycleCell = (known: boolean, day: number) =>
                known
                  ? { value: `dia ${day}`, muted: false }
                  : {
                      value: pres.connected ? 'não informado' : 'a definir',
                      muted: true,
                    };
              const subId = [
                pres.variantLabel,
                /\d/.test(card.last4) ? `•• ${card.last4}` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              // Sem limite, nada aqui: a mensagem única fica na
              // célula do limite (antes eram duas "não informado"
              // no mesmo tile). Com limite: % + disponível.
              const pctSub = view.hasLimit
                ? `${view.pct}% do ${view.adjustedLimit ? 'ajustado' : 'limite'}`
                : '';
              // §8.10: limite ausente com sync a caminho = skeleton
              // (a linha de conexão abaixo já diz "Atualizando
              // limites…"); consumido de cartão manual depende da
              // fatura do mês (bootstrap); sync com valor conhecido
              // só brilha, sem esconder o número.
              const limitLoading =
                limitCell.muted && (limitState === 'pending' || limitState === 'syncing');
              const usedLoading = dataLoading && !pres.connected;
              const cardSyncing = syncingId === card.id;
              return (
                <button
                  type="button"
                  className="ccard card-tile"
                  key={card.id}
                  onClick={() => setSelected(card)}
                  aria-label={`${pres.displayName}. Consumido ${formatBRL(view.used)}. ${cycleLabel(card, pres.connected)}.`}
                >
                  <span className="ct-head">
                    <span className="mini-card" style={{ background: pres.background }}>
                      <BankMark presentation={pres} />
                      {brand ? (
                        <span className={`mc-brand ${brand.cls}`}>
                          <img src={brand.src} alt={brand.alt} />
                        </span>
                      ) : (
                        <span className="mc-brand" style={{ fontSize: 9.5, fontWeight: 700, color: 'rgba(255,255,255,.9)' }}>
                          {pres.variantLabel || `•• ${card.last4}`}
                        </span>
                      )}
                    </span>
                    <span className="ct-id">
                      <span className="n">{pres.displayName}</span>
                      {subId && <span className="s ct-sub">{subId}</span>}
                    </span>
                    <span className="ct-chev" aria-hidden>›</span>
                  </span>
                  <span className="ct-stats">
                    <span className="ct-stat">
                      <span className="ct-k">Consumido</span>
                      <span className="ct-big val">
                        <LoadingValue loading={usedLoading} error={dataError && !pres.connected} syncing={cardSyncing} width="4.4em">
                          {formatBRL(view.used)}
                        </LoadingValue>
                      </span>
                      {pctSub && (
                        <span className="amt-sub">
                          <LoadingValue loading={usedLoading} syncing={cardSyncing} width="6em">
                            {pctSub}
                          </LoadingValue>
                        </span>
                      )}
                      {view.hasLimit && (
                        <span className="amt-sub val">
                          <LoadingValue loading={usedLoading} syncing={cardSyncing} width="7.5em">
                            disponível {formatBRL(view.available)}
                          </LoadingValue>
                        </span>
                      )}
                    </span>
                    <span className="ct-stat">
                      <span className="ct-k">{limitCell.label}</span>
                      <span className={`ct-big${limitCell.muted ? ' muted' : ' val'}`}>
                        <LoadingValue loading={limitLoading} syncing={cardSyncing && !limitCell.muted} width="4.4em">
                          {limitCell.value}
                        </LoadingValue>
                      </span>
                      {view.totalLimit && view.adjustedLimit ? (
                        <span className="ct-sub2 val">
                          <LoadingValue syncing={cardSyncing} width="7.5em">
                            ajustado {formatBRL(view.adjustedLimit)}
                          </LoadingValue>
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {view.hasLimit && (
                    <span
                      className="bar ct-bar"
                      role="img"
                      aria-label={`${view.pct}% do limite ${view.adjustedLimit ? 'ajustado ' : ''}consumido`}
                    >
                      <i
                        className={usedLoading ? 'lv-bar' : undefined}
                        style={usedLoading ? undefined : { width: `${Math.min(100, view.pct)}%` }}
                      />
                    </span>
                  )}
                  <span className="ct-cycle">
                    <span>
                      <span className="ct-k">Fecha</span>{' '}
                      <strong className={cycleCell(closeKnown, card.closeDay).muted ? 'muted' : undefined}>
                        {cycleCell(closeKnown, card.closeDay).value}
                      </strong>
                    </span>
                    <span>
                      <span className="ct-k">Vence</span>{' '}
                      <strong className={cycleCell(dueKnown, card.dueDay).muted ? 'muted' : undefined}>
                        {cycleCell(dueKnown, card.dueDay).value}
                      </strong>
                    </span>
                  </span>
                  {pres.connected ? (
                    <span className="ct-conn">
                      <span className="ct-conn-line">
                        <i className="sync-dot" aria-hidden />
                        Conectado via Open Finance
                      </span>
                      {limitState === 'pending' || limitState === 'syncing' ? (
                        <span className="ct-conn-line ct-sync">
                          Atualizando limites…
                        </span>
                      ) : limitState === 'failed' ? (
                        <span className="ct-conn-line ct-sync ct-warn">
                          Não foi possível atualizar os limites — toque no
                          cartão e sincronize.
                        </span>
                      ) : (
                        <span className="ct-conn-line ct-sync">
                          Última sincronização: {formatLastSync(item?.lastSyncAt)}
                        </span>
                      )}
                    </span>
                  ) : !view.hasLimit || !closeKnown || !dueKnown ? (
                    <span className="ct-note">Toque para ver e editar o ciclo</span>
                  ) : null}
                </button>
              );
            })
          )}

          {/* ── Anel de limite total (no lugar do antigo mini-mapa) ──
              §8.10: carregando mostra skeleton no anel (antes ele
              sumia e os zeros mentiriam); erro continua sem anel, com
              o card de erro acima explicando. */}
          {!loadError && (
            <LimitRing
              cardsCount={cards.length}
              totalLimit={limitTotals.totalLimit}
              totalUsed={limitTotals.totalUsed}
              usedNoLimit={limitTotals.usedNoLimit}
              dataReady={data !== null}
              loading={
                (loadingCards && cards.length === 0) ||
                (dataLoading && cards.length > 0) ||
                (limitTotals.totalLimit === 0 &&
                  cards.some((c) => {
                    const account = accountByCardId.get(c.id);
                    if (!account?.itemId) return false;
                    const st = limitStateFor(c, account);
                    return st === 'pending' || st === 'syncing';
                  }))
              }
              syncing={syncingId !== null}
              limitSyncPending={cards.some((c) => {
                const account = accountByCardId.get(c.id);
                if (!account?.itemId) return false;
                const st = limitStateFor(c, account);
                return st === 'pending' || st === 'syncing' || st === 'failed';
              })}
            />
          )}

          <p
            style={{
              fontSize: '13.5px',
              color: 'var(--ink-55)',
              lineHeight: 1.55,
              marginTop: 6,
            }}
          >
            O saldo consumido é o total bloqueado no limite. Ele é liberado aos poucos, conforme cada
            fatura é paga.
          </p>
        </div>
      </div>

      {/* ── Sheets ── */}
      <Scrim open={sheetOpen} onClick={closeSheets} />

      {/* Adicionar cartão: Open Finance em destaque (recomendado),
          manual continua visível logo abaixo */}
      <Sheet open={sheet === 'add'} keepMounted ariaLabel="Adicionar novo cartão">
        <div className="grab" />
        <h3>Adicionar novo cartão</h3>
        <p className="sub">Conta pessoal</p>
        <button type="button" className="sheet-row of-featured" onClick={() => setSheet('pluggy')}>
          <span className="ic of-ic" aria-hidden>
            <OpenFinanceSymbol size={30} />
          </span>
          <span className="grow">
            <span className="t1">
              Conectar via Open Finance <span className="of-badge">Recomendado</span>
            </span>
            <br />
            <span className="t2">Traz cartões, faturas e parcelas automaticamente</span>
          </span>
          <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
        </button>
        <button type="button" className="sheet-row" onClick={() => setSheet('manual')}>
          <span className="ic" aria-hidden>
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <rect x="3" y="5.5" width="18" height="13" rx="3.5" />
              <path d="M3 10.2h18" />
              <path d="M6.5 15h4" />
            </svg>
          </span>
          <span className="grow">
            <span className="t1">Adicionar cartão manual</span>
            <br />
            <span className="t2">Cadastro manual · nome, limite, fechamento e vencimento</span>
          </span>
          <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
        </button>
      </Sheet>

      {/* Add manual */}
      <Sheet open={sheet === 'manual'} keepMounted ariaLabel="Adicionar cartão manual">
        <div className="grab" />
        <h3>Adicionar cartão manual</h3>
        <p className="sub">Cadastro manual, sem conexão com o banco — o cartão entra na lista com o ciclo que você informar.</p>
        <div className="field">
          <label htmlFor="mc-name">Nome do cartão</label>
          <input id="mc-name" value={mcName} onChange={(e) => setMcName(e.target.value)} placeholder="Ex.: Cartão principal" />
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="mc-last4">Final (4 dígitos)</label>
            <input id="mc-last4" value={mcLast4} onChange={(e) => setMcLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="4021" />
          </div>
          <div className="field">
            <label htmlFor="mc-limit">Limite</label>
            <MoneyInput id="mc-limit" value={mcLimit} onChange={setMcLimit} />
          </div>
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="mc-close">Fecha dia</label>
            <input id="mc-close" type="number" min={1} max={31} value={mcClose} onChange={(e) => setMcClose(e.target.value)} placeholder="1" />
          </div>
          <div className="field">
            <label htmlFor="mc-due">Vence dia</label>
            <input id="mc-due" type="number" min={1} max={31} value={mcDue} onChange={(e) => setMcDue(e.target.value)} placeholder="8" />
          </div>
        </div>
        <div className="field">
          <label htmlFor="mc-gradient">Cor do cartão</label>
          <select id="mc-gradient" value={mcGradient} onChange={(e) => setMcGradient(e.target.value as Card['gradient'])}>
            {GRADIENT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={() => setSheet('add')}>
            Voltar
          </button>
          <button type="button" className="cta" style={{ flex: 1.4 }} onClick={() => void saveManualCard()} disabled={savingManual}>
            {savingManual ? 'Adicionando…' : 'Adicionar cartão'}
          </button>
        </div>
      </Sheet>

      {/* Conectar via Open Finance: o widget abre em modal
          centralizado sobre Cartões (portal no .v2.device) */}
      <Sheet open={sheet === 'pluggy'} keepMounted ariaLabel="Conectar via Open Finance">
        <div className="grab" />
        <h3>Conectar via Open Finance</h3>
        <p className="sub">
          Conecte seu banco pelo Open Finance para trazer cartões, faturas e parcelas
          automaticamente. Você autoriza no ambiente do seu banco — suas credenciais não passam
          pelo app.
        </p>
        <PluggyConnectLauncher
          label="Conectar via Open Finance"
          buttonClassName="cta"
          onToast={onToast}
          onModalOpen={() => setSheet(null)}
          onConnected={async () => {
            await loadAll(true); await onRefresh();
            setSheet(null);
            onToast('Conta conectada e sincronizada.');
          }}
        />
        <button type="button" className="cta ghosty" style={{ marginTop: 10 }} onClick={() => setSheet('add')}>
          Voltar
        </button>
      </Sheet>

      {/* Detalhe do cartão — TAREFA 6 · F8: o rodapé (Fecha/Vence +
          Fechar/Salvar ciclo) é fixo fora do scroller, no modelo da
          prévia (`#sheet-card` → `.sheet-scroll` + `.sheet-topblur`).
          Antes a sheet inteira rolava e o rodapé caía abaixo da dobra
          (scrollH 851 vs clientH 725). */}
      <Sheet open={!!selected} keepMounted className="sheet-card-detail" ariaLabel="Detalhe do cartão">
        {detailCard &&
          (() => {
            const selected = detailCard;
            const inv = invoiceByCard.get(selected.id);
            const account = accountByCardId.get(selected.id);
            const pres = cardPresentation(selected, account);
            const connected = pres.connected;
            const view = cardLimitView({
              limit: selected.limit,
              totalLimit: selected.totalLimit,
              adjustedLimit: selected.adjustedLimit,
              usedLimit: selected.usedLimit,
              availableLimit: selected.availableLimit,
              connectedBalance: account?.balance,
              invoiceTotal: inv?.invoiceTotal,
            });
            const brand = brandLogo(selected.variant);
            const range = inv
              ? { start: inv.expenseCycleStart, end: inv.expenseCycleEnd }
              : cycleRange(selected, month);
            const item = account?.itemId ? itemById.get(account.itemId) : undefined;
            const isSyncing = syncingId === selected.id;
            const isSynced = syncedId === selected.id;
            const closeKnown = selected.closeDay > 0 && selected.closeDayKnown !== false;
            // Estado dos limites (rodada 3.9 tarefa 2): campo ausente
            // sem sync concluído nesta sessão é "ainda não
            // sincronizado", nunca "não informado pelo banco".
            const limitState = connected
              ? limitStateFor(selected, account)
              : 'known';
            const absentText =
              limitState === 'pending' || limitState === 'syncing'
                ? 'atualizando…'
                : limitState === 'failed'
                  ? 'ainda não sincronizado'
                  : connected
                    ? 'não informado pelo banco'
                    : 'a definir';
            // §8.10: campo ausente com sync a caminho = skeleton no
            // lugar do valor (o card de sincronização abaixo já diz
            // "Atualizando limites…"); valor conhecido sincronizando
            // só brilha. Falha/não informado continuam texto honesto.
            const absentLoading =
              limitState === 'pending' || limitState === 'syncing';
            const absentNode = (
              <LoadingValue loading={absentLoading} width="6em">
                {absentText}
              </LoadingValue>
            );
            const kvMoney = (node: React.ReactNode) => (
              <LoadingValue syncing={isSyncing} width="4.6em" className="lv-val">
                {node}
              </LoadingValue>
            );
            return (
              <>
                <div className="sheet-scroll">
                  <div className="grab" />
                  <div className="big-card" style={{ background: pres.background }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, position: 'relative', zIndex: 1 }}>
                      <BankMark presentation={pres} size="big" />
                      <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', opacity: 0.92, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {pres.variantLabel}
                      </span>
                    </div>
                    <div className="bc-chip" />
                    <p className="bc-num">•••• •••• •••• {selected.last4 || '••••'}</p>
                    <p style={{ fontSize: 13.5, fontWeight: 600, opacity: 0.92, position: 'relative', zIndex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '72%' }}>
                      {pres.displayName}
                    </p>
                    {brand && (
                      <span className={`mc-brand ${brand.cls}`}>
                        <img src={brand.src} alt={brand.alt} />
                      </span>
                    )}
                  </div>

                  {/* Ciclo só quando o fechamento é conhecido: sem
                      ele, a linha do fechamento diz o estado uma
                      única vez (antes ciclo+fechamento repetiam o
                      mesmo "não informado pelo banco"). */}
                  {closeKnown && (
                    <div className="kv">
                      <span>Ciclo da fatura</span>
                      <strong>{formatCycleRange(range.start, range.end)}</strong>
                    </div>
                  )}
                  <div className="kv">
                    <span>Dia de fechamento</span>
                    <strong>{closeKnown ? `dia ${selected.closeDay}` : absentNode}</strong>
                  </div>
                  <div className="kv">
                    <span>Vencimento</span>
                    <strong>
                      {selected.dueDay > 0
                        ? `dia ${selected.dueDay}${inv ? ` · ${dateBR(inv.dueDate)}` : ''}`
                        : absentNode}
                    </strong>
                  </div>
                  {/* Limites (tarefa 4): conectado mostra Limite total e,
                      quando existe, o Limite ajustado — consumido e
                      disponível fecham com o ajustado. Sem ajustado,
                      só o total. Manual: um limite só. */}
                  {connected && view.totalLimit ? (
                    <div className="kv">
                      <span>Limite total</span>
                      <strong>{kvMoney(formatBRL(view.totalLimit))}</strong>
                    </div>
                  ) : null}
                  {connected && view.adjustedLimit ? (
                    <div className="kv">
                      <span>Limite ajustado</span>
                      <strong>{kvMoney(formatBRL(view.adjustedLimit))}</strong>
                    </div>
                  ) : null}
                  {!connected || (!view.totalLimit && !view.adjustedLimit) ? (
                    <div className="kv">
                      <span>{connected ? 'Limite total' : 'Limite'}</span>
                      <strong>
                        {view.hasLimit
                          ? kvMoney(formatBRL(view.limit))
                          : connected
                            ? absentNode
                            : 'não informado'}
                      </strong>
                    </div>
                  ) : null}
                  <div className="kv">
                    <span>Limite consumido</span>
                    <strong>
                      {kvMoney(
                        view.hasLimit ? `${formatBRL(view.used)} · ${view.pct}%` : formatBRL(view.used),
                      )}
                    </strong>
                  </div>
                  {/* Disponível só quando há limite: sem limite, a
                      linha do limite já disse o estado uma vez. */}
                  {view.hasLimit && (
                    <div className="kv">
                      <span>Disponível</span>
                      <strong>{kvMoney(formatBRL(view.available))}</strong>
                    </div>
                  )}
                  {connected && selected.minimumPayment ? (
                    <div className="kv">
                      <span>Pagamento mínimo</span>
                      <strong>{kvMoney(formatBRL(selected.minimumPayment))}</strong>
                    </div>
                  ) : null}
                  {connected && selected.additionalLast4?.length ? (
                    <div className="kv">
                      <span>Cartão adicional</span>
                      <strong>final {selected.additionalLast4.join(', final ')}</strong>
                    </div>
                  ) : null}
                  {view.hasLimit && (
                    <>
                      <div className="bar" style={{ margin: '12px 0 4px' }}>
                        <i style={{ width: `${Math.min(100, view.pct)}%` }} />
                      </div>
                      <p className="kv-note">
                        {view.adjustedLimit
                          ? 'Consumido e disponível fecham com o Limite ajustado, o teto que você definiu no banco. '
                          : ''}
                        O consumido é liberado conforme as faturas são pagas.
                      </p>
                    </>
                  )}

                  {connected ? (
                    <div className="sync-card">
                      <span className="sync-dot" />
                      <div className="sync-text">
                        <p className="sync-title">Conectado via Open Finance</p>
                        <p className="sync-sub">
                          {limitState === 'pending' || limitState === 'syncing'
                            ? 'Atualizando limites…'
                            : limitState === 'failed'
                              ? 'Não foi possível atualizar os limites. Toque em Sincronizar para tentar de novo.'
                              : `Última sincronização: ${formatLastSync(item?.lastSyncAt)}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={`open-pill sync-btn${isSyncing ? ' syncing' : ''}${isSynced ? ' done' : ''}`}
                        onClick={() => void handleSync(selected)}
                        disabled={isSyncing || !account?.itemId}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
                      >
                        <span className="sync-ic">
                          {isSynced ? (
                            <IconCheck />
                          ) : (
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                              <path d="M21 3v6h-6" />
                            </svg>
                          )}
                        </span>
                        {isSyncing ? 'Sincronizando…' : isSynced ? 'Sincronizado' : 'Sincronizar'}
                      </button>
                    </div>
                  ) : (
                    <p style={{ fontSize: 13, color: 'var(--ink-55)', marginTop: 14 }}>
                      Cartão sem conexão com o banco — atualizado manualmente.
                    </p>
                  )}

                  <p style={{ fontSize: 15, fontWeight: 700, margin: '18px 0 2px' }}>
                    {month === currentMonthKey()
                      ? 'Fatura atual: '
                      : `Fatura de ${monthLabel(month).split(' de ')[0].toLowerCase()}: `}
                    <LoadingValue
                      loading={dataLoading}
                      error={dataError && !inv}
                      syncing={isSyncing}
                      width="4.6em"
                      className="lv-val"
                    >
                      {formatBRL(inv ? inv.expensePostedTotal : 0)}
                    </LoadingValue>
                  </p>
                  <p style={{ fontSize: 13, color: 'var(--ink-55)' }}>
                    {inv
                      ? `Vence em ${dateBR(inv.expenseDueDate)}${closeKnown ? ` · ciclo ${formatCycleRange(range.start, range.end)}` : ''}`
                      : 'Sem fatura neste mês.'}
                  </p>
                </div>
                {/* Rodapé: conectado NÃO tem edição de ciclo (vem do
                    banco) — só Fechar. Manual mantém Fecha/Vence. */}
                <div className="sheet-foot">
                  {connected ? (
                    <button type="button" className="cta ghosty" style={{ width: '100%' }} onClick={() => setSelected(null)}>
                      Fechar
                    </button>
                  ) : (
                    <>
                      <div className="frow">
                        <div className="field">
                          <label htmlFor="cd-close">Fecha dia</label>
                          <input id="cd-close" type="number" min={1} max={31} value={editClose} onChange={(e) => setEditClose(e.target.value)} />
                        </div>
                        <div className="field">
                          <label htmlFor="cd-due">Vence dia</label>
                          <input id="cd-due" type="number" min={1} max={31} value={editDue} onChange={(e) => setEditDue(e.target.value)} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={() => setSelected(null)}>
                          Fechar
                        </button>
                        <button type="button" className="cta" style={{ flex: 1.4 }} onClick={() => void saveCycle()} disabled={savingCycle}>
                          {savingCycle ? 'Salvando…' : 'Salvar ciclo'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <div className="sheet-topblur" aria-hidden />
              </>
            );
          })()}
      </Sheet>
    </div>
  );
}
