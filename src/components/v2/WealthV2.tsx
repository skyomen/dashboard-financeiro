'use client';

/**
 * Patrimônio / Investimentos da versão 2 — Fase 7 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-invest):
 * Patrimônio total, investimentos financeiros, patrimônio físico (lista +
 * cadastro de bem).
 *
 * Zero dados fictícios: tudo vem de `GET /api/accounts` (saldos persistidos
 * em BRL) e de `GET /api/physical-assets`; o cadastro usa
 * `POST /api/physical-assets` e a remoção `DELETE /api/physical-assets`
 * (G4). O Patrimônio total é a mesma definição da Home e da Análise
 * (`computeWealth`): saldo em contas BRL + investimentos + bens físicos.
 * Contas em USD não são exibidas nem entram em nenhum total (decisão do
 * usuário, 2026-12-10, item 4). O limite consumido dos cartões NÃO
 * é patrimônio e não aparece aqui.
 *
 * Investimentos (tarefa 11): posições individuais contáveis (ACTIVE
 * com saldo > 0 — resgatada/zerada nunca aparece) com nome curto,
 * saldo, aplicado, rendimento, impostos, líquido, taxa e vencimento;
 * contas INVESTMENT de itens sem posições continuam listadas pelo
 * saldo. Sem dupla contagem e mesmo total da Home/Análise
 * (computeWealth único).
 *
 * Rodada 3.9 (tarefa 5): as posições só são gravadas num sync, e o
 * último sync tinha sido antes da migração da tabela — abrir
 * Patrimônio com banco conectado e nenhuma posição dispara UMA
 * sincronização automática (sem polling; falha tenta de novo ao
 * reabrir, e há botão manual). Sem reconectar nada. O estado vazio
 * distingue conectado-sem-posições ("nenhuma posição ativa na
 * conexão", após sync concluído) de não conectado (oferece
 * conectar em Cartões, via `onOpenCards`) — antes dizia "A
 * CONECTAR" mesmo com o banco já conectado e sem ação de sync.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatBRL } from '@/lib/month';
import type { AccountSummary, InvestmentPosition, PhysicalAsset } from '@/lib/types';
import { isCreditCardAccount } from '@/lib/types';
import {
  createPhysicalAsset,
  deletePhysicalAsset,
  friendlyError,
  isFriendlyErrorMessage,
  syncPluggyItem,
} from '@/lib/v2/api';
import { computeWealth } from '@/lib/v2/analysis';
import {
  countablePositions,
  formatDueDate,
  investmentRateLabel,
  itemsWithCountablePositions,
  positionProfit,
  positionTaxes,
  shortInvestmentName,
} from '@/lib/investments';
import { parseBRLInput } from '@/lib/money';
import { IconClose } from './icons';
import MoneyInput from './MoneyInput';
import { accountDisplayName } from './cardLogos';
import { LoadingValue, SkeletonLine } from './LoadingValue';

export interface WealthV2Props {
  open: boolean;
  onClose: () => void;
  accounts: AccountSummary[];
  physicalAssets: PhysicalAsset[];
  investmentPositions: InvestmentPosition[];
  /** Bootstrap do shell ainda não chegou (inicial/troca de mês). */
  dataLoading?: boolean;
  /** Bootstrap falhou sem dado: valores viram "—". */
  dataError?: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  /** Abre a tela de Cartões v2 (onde fica o Pluggy Connect). */
  onOpenCards: () => void;
  /** Abre a sheet de nova conta manual (rodada 3). */
  onOpenAddAccount: () => void;
}

const ASSET_TYPE_LABEL: Record<PhysicalAsset['type'], string> = {
  IMOVEL: 'Imóvel',
  VEICULO: 'Veículo',
  OUTRO: 'Outro',
};

function AssetTypeIcon({ type }: { type: PhysicalAsset['type'] }) {
  const common = {
    width: 25,
    height: 25,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: '#fff',
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  if (type === 'IMOVEL') {
    return (
      <svg {...common}>
        <path d="M4 11 12 4l8 7" />
        <path d="M6 9.5V20h12V9.5" />
        <path d="M10 20v-5h4v5" />
      </svg>
    );
  }
  if (type === 'VEICULO') {
    return (
      <svg {...common}>
        <path d="M5.6 16.8v-2.9l1.3-4A2.1 2.1 0 0 1 8.9 8.4h6.2a2.1 2.1 0 0 1 2 1.5l1.3 4v2.9" />
        <path d="M5.6 13.4h12.8" />
        <path d="M3.9 16.8h16.2" />
        <path d="M7.1 16.8v1.9M16.9 16.8v1.9" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5Z" />
      <path d="M4 8.5 12 13l8-4.5M12 13v7" />
    </svg>
  );
}

export default function WealthV2(props: WealthV2Props) {
  const { open, onClose, accounts, physicalAssets, investmentPositions, dataLoading = false, dataError = false, onRefresh, onToast, onOpenCards, onOpenAddAccount } = props;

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

  const wealth = useMemo(
    () => computeWealth(accounts, physicalAssets, investmentPositions),
    [accounts, physicalAssets, investmentPositions],
  );
  // Posições contáveis (defesa em profundidade: o bootstrap já filtra,
  // aqui filtra de novo — resgatada/zerada nunca renderiza).
  const positions = useMemo(
    () => countablePositions(investmentPositions),
    [investmentPositions],
  );
  // Contas INVESTMENT em BRL de itens SEM posições contáveis — as de
  // item com posições já estão representadas por elas (sem dupla).
  // Contas em USD não entram em lista/total (decisão 2026-12-10, item 4).
  const investments = useMemo(() => {
    const withPositions = itemsWithCountablePositions(investmentPositions);
    return accounts.filter(
      (a) =>
        a.type === 'INVESTMENT' &&
        (a.currencyCode || 'BRL') === 'BRL' &&
        !(a.itemId && withPositions.has(a.itemId)),
    );
  }, [accounts, investmentPositions]);
  // Contas bancárias/carteira em BRL (manuais e conectadas).
  const bankAccounts = useMemo(
    () => accounts.filter((a) => a.type !== 'INVESTMENT' && !isCreditCardAccount(a) && (a.currencyCode || 'BRL') === 'BRL'),
    [accounts],
  );

  /* ── Sync das posições (rodada 3.9 tarefa 5) ──
     Posição só entra num sync; se o último foi antes da migração da
     tabela, a lista fica vazia mesmo com o banco conectado. Abrir
     Patrimônio conectado e sem posições sincroniza UMA vez (sem
     polling, free tier); falha não bloqueia a sessão — reabrir tenta
     de novo, e o botão manual resolve na hora. Sem reconectar. */
  const connectedItemIds = useMemo(
    () =>
      Array.from(
        new Set(
          accounts
            .filter((a) => a.pluggyId && a.itemId)
            .map((a) => a.itemId as string),
        ),
      ),
    [accounts],
  );
  const [posSync, setPosSync] = useState<'idle' | 'syncing' | 'failed' | 'done'>(
    'idle',
  );
  const posSyncAttemptedRef = useRef(false);
  useEffect(() => {
    if (!visible) posSyncAttemptedRef.current = false;
  }, [visible]);

  const syncPositions = useCallback(
    async (silent = false): Promise<boolean> => {
      if (connectedItemIds.length === 0 || posSync === 'syncing') return false;
      setPosSync('syncing');
      try {
        for (const itemId of connectedItemIds) {
          const res = await syncPluggyItem(itemId);
          if (!res.ok)
            throw new Error(
              isFriendlyErrorMessage(res.error ?? '')
                ? res.error!
                : 'Falha na sincronização.',
            );
          // investments null = posições não gravadas neste sync
          // (busca falhou/tabela ausente): não finge sucesso.
          if (res.investments === null)
            throw new Error('Não foi possível atualizar os investimentos agora.');
        }
        await onRefresh();
        setPosSync('done');
        if (!silent) onToast('Investimentos sincronizados.');
        return true;
      } catch (err) {
        setPosSync('failed');
        if (!silent)
          onToast(friendlyError(err, 'Não foi possível sincronizar os investimentos.'));
        return false;
      }
    },
    [connectedItemIds, posSync, onRefresh, onToast],
  );

  // §8.10: conectado sem posições e sync ainda não concluído = o
  // valor de investimentos (e o patrimônio total, que o inclui) ainda
  // não chegou: skeleton, nunca R$ 0,00. Falha = "—" (o texto abaixo
  // explica e oferece tentar de novo). Sincronizando com posições já
  // conhecidas: o número fica, só brilha.
  const investmentsUnknown =
    connectedItemIds.length > 0 &&
    positions.length === 0 &&
    investments.length === 0 &&
    posSync !== 'done' &&
    posSync !== 'failed';
  const investmentsFailed =
    connectedItemIds.length > 0 &&
    positions.length === 0 &&
    investments.length === 0 &&
    posSync === 'failed';
  const investmentsSyncing = posSync === 'syncing' && !investmentsUnknown;

  useEffect(() => {
    if (!visible || posSyncAttemptedRef.current) return;
    if (connectedItemIds.length === 0 || positions.length > 0) return;
    if (posSync === 'done' || posSync === 'syncing') return;
    posSyncAttemptedRef.current = true;
    void syncPositions(true);
  }, [visible, connectedItemIds, positions.length, posSync, syncPositions]);

  /* ── Cadastro de bem físico ── */
  const [assetName, setAssetName] = useState('');
  const [assetType, setAssetType] = useState<PhysicalAsset['type']>('IMOVEL');
  const [assetValue, setAssetValue] = useState('');
  const [savingAsset, setSavingAsset] = useState(false);
  /* Exclusão em dois toques (sem confirm() nativo): o id em confirmação. */
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      setAssetName('');
      setAssetValue('');
    }
  }, [open ]);

  if (!visible) return null;

  async function addAsset() {
    const name = assetName.trim();
    if (!name) {
      onToast('Dê um nome ao bem');
      return;
    }
    const value = parseBRLInput(assetValue);
    if (!Number.isFinite(value) || value <= 0) {
      onToast('Informe o valor do bem');
      return;
    }
    setSavingAsset(true);
    try {
      await createPhysicalAsset({ name, type: assetType, value });
      await onRefresh();
      setAssetName('');
      setAssetValue('');
      onToast('Bem adicionado ao patrimônio');
    } catch (err) {
      onToast(friendlyError(err, 'Não foi possível cadastrar o bem.'));
    } finally {
      setSavingAsset(false);
    }
  }

  async function removeAsset(asset: PhysicalAsset) {
    if (confirmDeleteId !== asset.id) {
      setConfirmDeleteId(asset.id);
      return;
    }
    setDeletingId(asset.id);
    try {
      await deletePhysicalAsset(asset.id);
      await onRefresh();
      setConfirmDeleteId(null);
      onToast(`Bem ${asset.name} removido`);
    } catch (err) {
      onToast(friendlyError(err, 'Não foi possível remover o bem.'));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={`overlay ov-home open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`} id="ov-invest" aria-hidden={!open}>
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
      <div className="topbar">
        <span className="tb-blur tb-l3" />
        <span className="tb-blur tb-l4" />
        <span className="tb-blur tb-l5" />
        <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar">
          <IconClose />
        </button>
        <p style={{ fontWeight: 700, fontSize: 16 }}>Investimentos</p>
      </div>
      <div className="scroll no-nav">
        <h2 className="screen-title" style={{ fontSize: 30 }}>
          Patrimônio
        </h2>

        {/* ── Patrimônio total ── */}
        <div className="card" style={{ marginTop: 8 }}>
          <p style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>Patrimônio total</p>
          <p style={{ fontSize: 30, fontWeight: 800, marginTop: 4 }}>
            <LoadingValue
              loading={dataLoading || investmentsUnknown}
              error={dataError || investmentsFailed}
              syncing={investmentsSyncing}
              width="4.8em"
              className="lv-val"
            >
              {formatBRL(wealth.total)}
            </LoadingValue>
          </p>
          <div className="minirow" style={{ marginTop: 8 }}>
            <div className="grow">
              <p className="t1">Saldo em contas</p>
              <p className="t2">Contas em BRL</p>
            </div>
            <p style={{ fontWeight: 700 }}>
              <LoadingValue loading={dataLoading} error={dataError} width="4.6em" className="lv-val">
                {formatBRL(wealth.balanceBRL)}
              </LoadingValue>
            </p>
          </div>
          <div className="minirow">
            <div className="grow">
              <p className="t1">Investimentos financeiros</p>
              <p className="t2">
                {positions.length > 0
                  ? `${positions.length} ${positions.length === 1 ? 'posição ativa' : 'posições ativas'}`
                  : investments.length > 0
                    ? investments.map((a) => accountDisplayName(a)).slice(0, 2).join(' · ') +
                      (investments.length > 2 ? ` e mais ${investments.length - 2}` : '')
                    : connectedItemIds.length > 0
                      ? posSync === 'done'
                        ? 'Nenhuma posição ativa na conexão'
                        : 'Buscando posições da conexão…'
                      : 'Posições virão da conexão com o banco'}
              </p>
            </div>
            <p style={{ fontWeight: 700 }}>
              <LoadingValue
                loading={dataLoading || investmentsUnknown}
                error={dataError || investmentsFailed}
                syncing={investmentsSyncing}
                width="4.6em"
                className="lv-val"
              >
                {formatBRL(wealth.investments)}
              </LoadingValue>
            </p>
          </div>
          <div className="minirow">
            <div className="grow">
              <p className="t1">Patrimônio físico</p>
              <p className="t2">Bens cadastrados por você</p>
            </div>
            <p style={{ fontWeight: 700 }}>
              <LoadingValue loading={dataLoading} error={dataError} width="4.6em" className="lv-val">
                {formatBRL(wealth.physicalTotal)}
              </LoadingValue>
            </p>
          </div>
        </div>

        {/* ── Contas (manuais e conectadas) ── */}
        <div className="sec-head">
          <h3>Contas</h3>
        </div>
        <div className="card">
          {bankAccounts.length === 0 && dataLoading ? (
            <div aria-hidden>
              <SkeletonLine width="72%" />
              <SkeletonLine width="56%" />
            </div>
          ) : bankAccounts.length === 0 ? (
            <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
              {dataError
                ? 'Não foi possível carregar suas contas.'
                : 'Nenhuma conta cadastrada. Cadastre uma conta manual para lançar Pix e débitos, ou conecte pelo Open Finance.'}
            </p>
          ) : (
            bankAccounts.map((a) => (
              <div className="minirow" key={a.id}>
                <div className="grow">
                  <p className="t1">{accountDisplayName(a)}</p>
                  <p className="t2">
                    {a.manual
                      ? `Manual · ${a.accountKind === 'poupanca' ? 'poupança' : a.accountKind === 'carteira' ? 'carteira' : 'corrente'} · ${
                          (a.dueDay ?? 0) > 0 ? `vence dia ${a.dueDay} do mês seguinte` : 'na hora (Pix)'
                        }`
                      : 'Conectada'}
                  </p>
                </div>
                <p style={{ fontWeight: 700 }}>
                  <LoadingValue loading={dataLoading} syncing={investmentsSyncing} width="4.6em" className="lv-val">
                    {formatBRL(a.balance)}
                  </LoadingValue>
                </p>
              </div>
            ))
          )}
          <button type="button" className="cta ghosty" style={{ marginTop: 12 }} onClick={onOpenAddAccount}>
            Adicionar conta
          </button>
        </div>

        {/* ── Investimentos financeiros ── */}
        <div className="sec-head">
          <h3>Investimentos financeiros</h3>
        </div>
        <div className="card">
          {positions.length === 0 && investments.length === 0 ? (
            connectedItemIds.length > 0 ? (
              <>
                {investmentsUnknown && (
                  <div aria-hidden style={{ marginBottom: 10 }}>
                    <SkeletonLine width="84%" />
                    <SkeletonLine width="64%" />
                  </div>
                )}
                <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
                  {posSync === 'failed'
                    ? 'Não foi possível buscar suas posições agora. Toque em Sincronizar para tentar de novo — não precisa reconectar o banco.'
                    : posSync === 'done'
                      ? 'Nenhuma posição ativa encontrada na sua conexão. Posições resgatadas ou zeradas não aparecem aqui.'
                      : 'Buscando suas posições na conexão com o banco…'}
                </p>
                <button
                  type="button"
                  className="cta ghosty"
                  style={{ marginTop: 12 }}
                  onClick={() => void syncPositions()}
                  disabled={posSync === 'syncing'}
                >
                  {posSync === 'syncing' ? 'Sincronizando…' : 'Sincronizar investimentos'}
                </button>
              </>
            ) : (
              <>
                <div className="minirow" style={{ paddingTop: 2 }}>
                  <div className="grow">
                    <p className="t1">Investimentos do banco</p>
                    <p className="t2">Posições e saldos virão da conexão com o banco, como os cartões</p>
                  </div>
                  <span className="badge" style={{ background: 'rgba(242,184,75,.25)', color: '#ffd98a' }}>
                    A CONECTAR
                  </span>
                </div>
                <button type="button" className="cta ghosty" style={{ marginTop: 12 }} onClick={onOpenCards}>
                  Conectar via Open Finance
                </button>
              </>
            )
          ) : (
            <>
              {positions.map((pos) => {
                const rate = investmentRateLabel(pos);
                const due = formatDueDate(pos.dueDate);
                const profit = positionProfit(pos);
                const taxes = positionTaxes(pos);
                const detail = [
                  rate,
                  due ? `vence ${due}` : null,
                  pos.taxExempt ? 'isento de IR' : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const moneyLine = [
                  pos.amountOriginal !== undefined
                    ? `aplicado ${formatBRL(pos.amountOriginal)}`
                    : null,
                  profit !== null
                    ? `rendimento ${profit >= 0 ? '+' : '−'}${formatBRL(Math.abs(profit))}`
                    : null,
                  taxes !== null && taxes > 0 ? `impostos ${formatBRL(taxes)}` : null,
                  pos.amountWithdrawal !== undefined &&
                  Math.abs(pos.amountWithdrawal - pos.balance) >= 0.01
                    ? `líquido p/ saque ${formatBRL(pos.amountWithdrawal)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div className="minirow" key={pos.id} style={{ alignItems: 'flex-start' }}>
                    <div className="grow">
                      <p className="t1">{shortInvestmentName(pos)}</p>
                      {detail && <p className="t2">{detail}</p>}
                      {moneyLine && <p className="t2">{moneyLine}</p>}
                    </div>
                    <p style={{ fontWeight: 700 }}>
                      <LoadingValue syncing={investmentsSyncing} width="4.6em" className="lv-val">
                        {formatBRL(pos.balance)}
                      </LoadingValue>
                    </p>
                  </div>
                );
              })}
              {investments.map((a) => (
                <div className="minirow" key={a.id}>
                  <div className="grow">
                    <p className="t1">{accountDisplayName(a)}</p>
                    <p className="t2">Conta de investimento</p>
                  </div>
                  <p style={{ fontWeight: 700 }}>
                    <LoadingValue syncing={investmentsSyncing} width="4.6em" className="lv-val">
                      {formatBRL(a.balance)}
                    </LoadingValue>
                  </p>
                </div>
              ))}
              {(positions.length > 1 || investments.length > 0) && (
                <div className="minirow">
                  <div className="grow">
                    <p className="t1">Total em investimentos</p>
                  </div>
                  <p style={{ fontWeight: 800 }}>
                    <LoadingValue syncing={investmentsSyncing} width="4.6em" className="lv-val">
                      {formatBRL(wealth.investments)}
                    </LoadingValue>
                  </p>
                </div>
              )}
              {connectedItemIds.length > 0 && (
                <button
                  type="button"
                  className="cta ghosty"
                  style={{ marginTop: 12 }}
                  onClick={() => void syncPositions()}
                  disabled={posSync === 'syncing'}
                >
                  {posSync === 'syncing' ? 'Sincronizando…' : 'Sincronizar investimentos'}
                </button>
              )}
            </>
          )}
        </div>

        {/* ── Patrimônio físico ── */}
        <div className="sec-head">
          <h3>Patrimônio físico</h3>
        </div>
        <div className="card" style={{ padding: '6px 18px' }}>
          {physicalAssets.length === 0 && dataLoading ? (
            <div aria-hidden style={{ padding: '10px 2px' }}>
              <SkeletonLine width="68%" />
            </div>
          ) : physicalAssets.length === 0 ? (
            <p style={{ padding: '16px 2px', color: 'var(--ink-55)', fontSize: '14.5px' }}>
              {dataError ? 'Não foi possível carregar os bens.' : 'Nenhum bem físico cadastrado ainda.'}
            </p>
          ) : (
            physicalAssets.map((a) => (
              <div className="minirow phys-row" key={a.id}>
                <div className="ic">
                  <AssetTypeIcon type={a.type} />
                </div>
                <div className="grow">
                  <p className="t1">{a.name}</p>
                  <p className="t2">{ASSET_TYPE_LABEL[a.type]}</p>
                </div>
                <p style={{ fontWeight: 700 }}>
                  <LoadingValue loading={dataLoading} width="4.6em" className="lv-val">
                    {formatBRL(a.value)}
                  </LoadingValue>
                </p>
                <button
                  type="button"
                  className={`phys-del${confirmDeleteId === a.id ? ' confirming' : ''}`}
                  onClick={() => removeAsset(a)}
                  disabled={deletingId === a.id}
                  aria-label={`Remover ${a.name}`}
                >
                  {deletingId === a.id ? '…' : confirmDeleteId === a.id ? 'Confirmar?' : 'Excluir'}
                </button>
              </div>
            ))
          )}
        </div>

        {/* ── Cadastrar bem físico ── */}
        <div className="sec-head">
          <h3>Cadastrar bem físico</h3>
        </div>
        <div className="card">
          <div className="field">
            <label htmlFor="ph-name">Nome do bem</label>
            <input
              id="ph-name"
              placeholder="Ex.: Apartamento, Carro, Terreno…"
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
            />
          </div>
          <div className="frow">
            <div className="field">
              <label htmlFor="ph-type">Tipo</label>
              <select
                id="ph-type"
                value={assetType}
                onChange={(e) => setAssetType(e.target.value as PhysicalAsset['type'])}
              >
                <option value="IMOVEL">Imóvel</option>
                <option value="VEICULO">Veículo</option>
                <option value="OUTRO">Outro</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ph-value">Valor</label>
              <MoneyInput id="ph-value" value={assetValue} onChange={setAssetValue} />
            </div>
          </div>
          <button type="button" className="cta" onClick={addAsset} disabled={savingAsset}>
            {savingAsset ? 'Adicionando…' : 'Adicionar bem'}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
