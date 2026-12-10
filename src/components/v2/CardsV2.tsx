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
 * cartão em sheet (ciclo, fechamento/vencimento editáveis, fatura atual,
 * sync por cartão) e mini-mapa de ATMs embutido na própria página.
 *
 * Zero dados fictícios: cartões de GET /api/cards, fatura/consumo do mês
 * de GET /api/dashboard (summary.cards), conexões de GET /api/pluggy/items
 * (só o número de ativas; "3 de 5" da prévia era mock e some). Sem
 * cartões, estado vazio honesto. O 3º valor do carrossel ("Saldo
 * previsto") continua fora — só Total a pagar e Saldo em contas.
 * Logos de banco/bandeira continuam como texto (nada de data-URIs).
 *
 * Sync por cartão: o cartão gerado pelo sync tem id = pluggyId da conta
 * de origem (ver src/lib/pluggy/sync.ts); a conta (GET /api/accounts)
 * dá o itemId da conexão → POST /api/pluggy/sync { itemId } atualiza o
 * lastSyncAt do item. Cartão manual não tem conta Pluggy: mostra
 * "atualizado manualmente", sem botão de sync.
 */
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cycleRange, formatCycleRange } from '@/lib/billing';
import { formatBRL, monthShort } from '@/lib/month';
import type { AccountSummary, Card } from '@/lib/types';
import { createCard,
  fetchCards,
  fetchPluggyItems,
  syncPluggyItem,
  updateCard,
  type DashboardResponse,
  type PluggyItem, friendlyError, isFriendlyErrorMessage } from '@/lib/v2/api';
import PluggyConnectLauncher from '@/components/PluggyConnectLauncher';
import { bankLogoSrc, brandLogo } from './cardLogos';
import { cardSkin } from './HomeV2';
import { IconCheck, IconClose } from './icons';

// O Leaflet não roda no servidor: o mapa só existe no navegador, e o
// chunk só baixa quando a tela de Cartões abre.
const AtmMap = dynamic(() => import('./AtmMap'), { ssr: false });

export interface CardsV2Props {
  open: boolean;
  onClose: () => void;
  /** Id do cartão cujo detalhe deve abrir junto (vindo da Home). */
  initialCardId: string | null;
  onInitialCardConsumed: () => void;
  month: string;
  data: DashboardResponse | null;
  accounts: AccountSummary[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

/** Limite de conexões do Meu Pluggy (o "de 5" da prévia). */
const PLUGGY_LIMIT = 5;

const GRADIENT_OPTIONS: { value: Card['gradient']; label: string }[] = [
  { value: 'default', label: 'Padrão (azul-petróleo)' },
  { value: 'nubank', label: 'Roxo (Nubank)' },
  { value: 'btg', label: 'Azul-escuro (BTG)' },
  { value: 'xp', label: 'Preto (XP)' },
  { value: 'itau', label: 'Azul (Itaú)' },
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

/** "1.234,56" / "1234.56" / "1234" → número (ou NaN). */
function parseBRLInput(raw: string): number {
  const s = raw.trim().replace(/\s/g, '');
  if (!s) return NaN;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Number(normalized);
}

type SheetId = 'add' | 'manual' | 'pluggy' | null;

export default function CardsV2(props: CardsV2Props) {
  const { open, onClose, initialCardId, onInitialCardConsumed, month, data, accounts, onRefresh, onToast } =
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

  /* ── Dados ── */
  const [cards, setCards] = useState<Card[]>([]);
  const [items, setItems] = useState<PluggyItem[]>([]);
  const [loadingCards, setLoadingCards] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoadingCards(true);
    setLoadError(null);
    try {
      const [cs, its] = await Promise.all([fetchCards(), fetchPluggyItems()]);
      setCards(cs);
      setItems(its);
    } catch (err) {
      setLoadError(friendlyError(err, 'Falha ao carregar os cartões.'));
    } finally {
      setLoadingCards(false);
    }
  }, []);

  useEffect(() => {
    if (visible) void loadAll();
  }, [visible, loadAll]);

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
  const itemById = useMemo(() => new Map(items.map((i) => [i.itemId, i])), [items]);
  const activeItems = useMemo(() => items.filter((i) => i.status === 'ACTIVE'), [items]);
  const pluggyUsed = Math.min(activeItems.length, PLUGGY_LIMIT);

  /* ── Sheets ── */
  const [sheet, setSheet] = useState<SheetId>(null);
  const [selected, setSelected] = useState<Card | null>(null);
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
  const syncedTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (syncedTimer.current) window.clearTimeout(syncedTimer.current);
    },
    [],
  );

  const handleSync = useCallback(
    async (card: Card) => {
      const itemId = accountByCardId.get(card.id)?.itemId;
      if (!itemId || syncingId) return;
      setSyncingId(card.id);
      try {
        const res = await syncPluggyItem(itemId);
        if (!res.ok)
          throw new Error(
            isFriendlyErrorMessage(res.error ?? '') ? res.error! : 'Falha na sincronização.',
          );
        setSyncedId(card.id);
        if (syncedTimer.current) window.clearTimeout(syncedTimer.current);
        syncedTimer.current = window.setTimeout(() => setSyncedId(null), 2200);
        await Promise.all([loadAll(), onRefresh()]);
        onToast('Cartão sincronizado via Pluggy');
      } catch (err) {
        onToast(friendlyError(err, 'Falha na sincronização.'));
      } finally {
        setSyncingId(null);
      }
    },
    [accountByCardId, syncingId, loadAll, onRefresh, onToast],
  );

  /* ── Detalhe: edição de fechamento/vencimento ── */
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
      await Promise.all([loadAll(), onRefresh()]);
      onToast('Ciclo do cartão atualizado.');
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
      await Promise.all([loadAll(), onRefresh()]);
      onToast('Cartão adicionado.');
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

          {/* ── Integração Pluggy: só "N de 5", sem listar conexões ── */}
          <div className="card" style={{ marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span className="pluggy-tile" aria-hidden>
                Pluggy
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
                    Conexões Pluggy
                  </p>
                  <p style={{ fontSize: 21, fontWeight: 800 }}>
                    {activeItems.length} de {PLUGGY_LIMIT}
                  </p>
                </div>
                <div className="pluggy-bars" aria-hidden="true">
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
            <div className="card">
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                Carregando seus cartões…
              </p>
            </div>
          ) : loadError ? (
            <div className="card">
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                Não foi possível carregar os cartões.
              </p>
              <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => void loadAll()}>
                Tentar de novo
              </button>
            </div>
          ) : cards.length === 0 ? (
            <div className="card">
              <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                Nenhum cartão cadastrado ainda. Conecte um banco via Open Finance ou cadastre um cartão
                manualmente — ele aparece aqui com limite, fatura e ciclo.
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={() => setSheet('manual')}>
                  Add manual
                </button>
                <button type="button" className="cta" style={{ flex: 1.4 }} onClick={() => setSheet('pluggy')}>
                  Conectar via OpenFinance
                </button>
              </div>
            </div>
          ) : (
            cards.map((card) => {
              const inv = invoiceByCard.get(card.id);
              const used = inv && card.limit > 0 ? (card.limit * inv.limitUsedPct) / 100 : 0;
              const pct = inv && card.limit > 0 ? Math.round(inv.limitUsedPct) : 0;
              const bankSrc = bankLogoSrc(card.gradient);
              const brand = brandLogo(card.variant);
              return (
                <button
                  type="button"
                  className="ccard"
                  key={card.id}
                  onClick={() => setSelected(card)}
                >
                  <span className={`mini-card ${cardSkin(card.gradient)}`}>
                    {/* TAREFA 6 · F6: logos em imagem, como na prévia —
                        logo do banco em cima, bandeira embaixo à direita.
                        Antes era texto ("NUBANK" / "Ultravioleta") e o
                        chip amarelo (::after) cobria o texto da variant. */}
                    {bankSrc ? (
                      <span className="mc-logo" data-bank={card.gradient}>
                        <img src={bankSrc} alt={card.name.split('·')[0].trim()} />
                      </span>
                    ) : (
                      <span
                        className="mc-logo"
                        style={{ fontSize: 10, fontWeight: 800, color: '#fff', letterSpacing: '.06em', textTransform: 'uppercase' }}
                      >
                        {card.name.split('·')[0].trim()}
                      </span>
                    )}
                    {brand ? (
                      <span className={`mc-brand ${brand.cls}`}>
                        <img src={brand.src} alt={brand.alt} />
                      </span>
                    ) : (
                      <span className="mc-brand" style={{ fontSize: 9.5, fontWeight: 700, color: 'rgba(255,255,255,.9)' }}>
                        {card.variant || `final ${card.last4}`}
                      </span>
                    )}
                  </span>
                  <span className="grow">
                    <span className="n" style={{ display: 'block' }}>
                      {card.name}
                    </span>
                    <span className="s" style={{ display: 'block' }}>
                      {card.limit > 0
                        ? `Fecha dia ${card.closeDay} · vence dia ${card.dueDay} · ${pct}% do limite`
                        : 'Limite a definir · toque para editar o ciclo'}
                    </span>
                    {card.limit > 0 && (
                      <span className="bar" style={{ display: 'block' }}>
                        <i style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </span>
                  {card.limit > 0 ? (
                    <span className="ccard-amt" style={{ textAlign: 'right' }}>
                      <span style={{ display: 'block', fontWeight: 700 }}>{formatBRL(used)}</span>
                      <span style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-55)' }}>
                        de {formatBRL(card.limit)}
                      </span>
                    </span>
                  ) : (
                    <span className="open-pill">Editar</span>
                  )}
                </button>
              );
            })
          )}

          {/* ── Mini-mapa de ATMs (só nesta tela; Leaflet sob demanda) ── */}
          {visible && <AtmMap />}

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
      {sheetOpen && <div className="scrim on" onClick={closeSheets} aria-hidden />}

      {/* Add cartão: manual ou OpenFinance */}
      <div className={`sheet${sheet === 'add' ? ' on' : ''}`} role="dialog" aria-label="Adicionar novo cartão" aria-hidden={sheet !== 'add'}>
        <div className="grab" />
        <h3>Adicionar novo cartão</h3>
        <p className="sub">Conta pessoal</p>
        <button type="button" className="sheet-row" onClick={() => setSheet('manual')}>
          <span className="ic" aria-hidden>
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <rect x="3" y="5.5" width="18" height="13" rx="3.5" />
              <path d="M3 10.2h18" />
              <path d="M6.5 15h4" />
            </svg>
          </span>
          <span className="grow">
            <span className="t1">Add cartão manual</span>
            <br />
            <span className="t2">Cadastro manual · nome, limite, fechamento e vencimento</span>
          </span>
          <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
        </button>
        <button type="button" className="sheet-row" onClick={() => setSheet('pluggy')}>
          <span className="ic" aria-hidden>
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
              <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
            </svg>
          </span>
          <span className="grow">
            <span className="t1">Add via OpenFinance</span>
            <br />
            <span className="t2">Conectar o banco pela Pluggy · traz cartões, faturas e parcelas</span>
          </span>
          <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
        </button>
      </div>

      {/* Add manual */}
      <div className={`sheet${sheet === 'manual' ? ' on' : ''}`} role="dialog" aria-label="Add cartão manual" aria-hidden={sheet !== 'manual'}>
        <div className="grab" />
        <h3>Add cartão manual</h3>
        <p className="sub">Cadastro manual, sem conexão Pluggy — o cartão entra na lista com o ciclo que você informar.</p>
        <div className="field">
          <label htmlFor="mc-name">Nome do cartão</label>
          <input id="mc-name" value={mcName} onChange={(e) => setMcName(e.target.value)} placeholder="Ex.: Nubank · Roxinho" />
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="mc-last4">Final (4 dígitos)</label>
            <input id="mc-last4" value={mcLast4} onChange={(e) => setMcLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="4021" />
          </div>
          <div className="field">
            <label htmlFor="mc-limit">Limite (R$)</label>
            <input id="mc-limit" value={mcLimit} onChange={(e) => setMcLimit(e.target.value)} inputMode="decimal" placeholder="0,00" />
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
      </div>

      {/* Add via OpenFinance */}
      <div className={`sheet${sheet === 'pluggy' ? ' on' : ''}`} role="dialog" aria-label="Add via OpenFinance — Pluggy Connect" aria-hidden={sheet !== 'pluggy'}>
        <div className="grab" />
        <h3>Add via OpenFinance</h3>
        <p className="sub">
          Conecte seu banco pelo Open Finance (Pluggy) para trazer cartões, faturas e parcelas
          automaticamente. A conexão aparece no contador “N de 5” — no máximo 5 conexões.
        </p>
        <PluggyConnectLauncher
          label="Conectar via Open Finance"
          buttonClassName="cta"
          onConnected={async () => {
            await Promise.all([loadAll(), onRefresh()]);
            setSheet(null);
            onToast('Conta conectada e sincronizada.');
          }}
        />
        <button type="button" className="cta ghosty" style={{ marginTop: 10 }} onClick={() => setSheet('add')}>
          Voltar
        </button>
      </div>

      {/* Detalhe do cartão — TAREFA 6 · F8: o rodapé (Fecha/Vence +
          Fechar/Salvar ciclo) é fixo fora do scroller, no modelo da
          prévia (`#sheet-card` → `.sheet-scroll` + `.sheet-topblur`).
          Antes a sheet inteira rolava e o rodapé caía abaixo da dobra
          (scrollH 851 vs clientH 725). */}
      <div className={`sheet sheet-card-detail${selected ? ' on' : ''}`} role="dialog" aria-label="Detalhe do cartão" aria-hidden={!selected}>
        {selected &&
          (() => {
            const inv = invoiceByCard.get(selected.id);
            const used = inv && selected.limit > 0 ? (selected.limit * inv.limitUsedPct) / 100 : 0;
            const pct = inv && selected.limit > 0 ? Math.round(inv.limitUsedPct) : 0;
            const avail = selected.limit > 0 ? selected.limit - used : 0;
            const bankSrc = bankLogoSrc(selected.gradient);
            const brand = brandLogo(selected.variant);
            const range = cycleRange(selected, month);
            const account = accountByCardId.get(selected.id);
            const item = account?.itemId ? itemById.get(account.itemId) : undefined;
            const isSyncing = syncingId === selected.id;
            const isSynced = syncedId === selected.id;
            return (
              <>
                <div className="sheet-scroll">
                  <div className="grab" />
                  <div className={`big-card cc-${selected.gradient}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', position: 'relative', zIndex: 1 }}>
                    {/* TAREFA 6 · F6: logo do banco em imagem (prévia) no
                        lugar do nome em texto; sem logo, o nome em texto. */}
                    {bankSrc ? (
                      <span className="mc-logo" data-bank={selected.gradient}>
                        <img src={bankSrc} alt={selected.name.split('·')[0].trim()} />
                      </span>
                    ) : (
                      <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', opacity: 0.92 }}>
                        {selected.name.split('·')[0].trim()}
                      </span>
                    )}
                    <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', opacity: 0.92 }}>
                      {selected.variant || ''}
                    </span>
                  </div>
                  <div className="bc-chip" />
                  <p className="bc-num">•••• •••• •••• {selected.last4 || '••••'}</p>
                  <p style={{ fontSize: 13.5, fontWeight: 600, opacity: 0.92, position: 'relative', zIndex: 1 }}>
                    {selected.name}
                  </p>
                  {brand && (
                    <span className={`mc-brand ${brand.cls}`}>
                      <img src={brand.src} alt={brand.alt} />
                    </span>
                  )}
                </div>

                <div className="kv">
                  <span>Ciclo da fatura</span>
                  <strong>{formatCycleRange(range.start, range.end)}</strong>
                </div>
                <div className="kv">
                  <span>Dia de fechamento</span>
                  <strong>dia {selected.closeDay || '—'}</strong>
                </div>
                <div className="kv">
                  <span>Vencimento</span>
                  <strong>
                    dia {selected.dueDay || '—'}
                    {inv ? ` · ${dateBR(inv.dueDate)}` : ''}
                  </strong>
                </div>
                <div className="kv">
                  <span>Limite</span>
                  <strong>{selected.limit > 0 ? formatBRL(selected.limit) : 'não informado'}</strong>
                </div>
                <div className="kv">
                  <span>Limite consumido</span>
                  <strong>
                    {selected.limit > 0 ? `${formatBRL(used)} · ${pct}%` : '—'}
                  </strong>
                </div>
                {selected.limit > 0 && (
                  <>
                    <div className="bar" style={{ margin: '12px 0 4px' }}>
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <p style={{ fontSize: 13, color: 'var(--ink-55)' }}>
                      Disponível: {formatBRL(avail)} · o consumido é liberado conforme as faturas são pagas.
                    </p>
                  </>
                )}

                {item ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16, background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.09)', borderRadius: 16, padding: '13px 15px' }}>
                    <span className="sync-dot" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: 14.5, fontWeight: 600 }}>Conectado via Pluggy</p>
                      <p style={{ fontSize: 13, color: 'var(--ink-55)' }}>
                        Última sincronização: {formatLastSync(item.lastSyncAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={`open-pill sync-btn${isSyncing ? ' syncing' : ''}${isSynced ? ' done' : ''}`}
                      onClick={() => void handleSync(selected)}
                      disabled={isSyncing}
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
                    Cartão sem conexão Pluggy — atualizado manualmente.
                  </p>
                )}

                <p style={{ fontSize: 15, fontWeight: 700, margin: '18px 0 2px' }}>
                  Fatura atual: {formatBRL(inv ? inv.invoiceTotal : 0)}
                </p>
                <p style={{ fontSize: 13, color: 'var(--ink-55)' }}>
                  {inv
                    ? `Vence em ${dateBR(inv.dueDate)} · ciclo ${formatCycleRange(range.start, range.end)}`
                    : 'Sem fatura neste mês.'}
                </p>

                </div>
                <div className="sheet-foot">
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
                </div>
                <div className="sheet-topblur" aria-hidden />
              </>
            );
          })()}
      </div>
    </div>
  );
}
