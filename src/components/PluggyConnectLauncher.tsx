'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isFriendlyErrorMessage } from '@/lib/friendly-error';
import { buildPluggyConnectProps } from '@/lib/pluggy/connect-config';
import dynamic from 'next/dynamic';

// O SDK do widget (zoid) toca em `window` no import — não pode ser
// avaliado no servidor durante a pré-renderização da página. Carrega só
// no navegador, quando o usuário abre o widget.
const PluggyConnect = dynamic(() => import('react-pluggy-connect').then((m) => m.PluggyConnect), {
  ssr: false,
});

/**
 * Botão + widget de conexão via Open Finance, usado pela tela de
 * Cartões v2 (CardsV2). O nome do provedor só aparece dentro do
 * próprio widget, depois do clique em conectar — nas páginas do app a
 * marca é Open Finance (rodada 3, entrega 3, tarefa 7).
 *
 * Modal centralizado: o SDK injeta um overlay `position: fixed` e o
 * modal como irmão em fluxo normal dentro do elemento onde é montado.
 * Montado dentro da sheet (transform + backdrop-filter + overflow),
 * o fixed virava relativo à sheet e o modal ficava recortado dentro
 * da bandeja — "abre dentro da bandeja e não dá para ver a página".
 * Por isso o widget agora monta via portal no nível do `.v2.device`,
 * num host próprio (`.connect-host`, cards.css) que é o bloco
 * contenedor do fixed e centraliza o modal sobre a página de Cartões,
 * acima de overlay/sheet/tabbar e abaixo do toast. Fechar/cancelar
 * desmonta o host e volta para Cartões intacta.
 *
 * Fluxo (nada aqui finge conexão antes do onSuccess):
 *   1. Clique → POST /api/pluggy/connect-token (só o servidor vê o
 *      CLIENT_ID/CLIENT_SECRET; o frontend só recebe o accessToken,
 *      válido 30 min, e o selectedConnectorId quando descoberto) →
 *      fecha a bandeja e abre o modal com `includeSandbox` em dev.
 *
 * Conexão mais direta (tarefa 10, ver src/lib/pluggy/connect-config.ts):
 * com o conector MeuPluggy descoberto no servidor, o widget pula a
 * lista de instituições (selectedConnectorId), restringe a lista a ele
 * (connectorIds), não força OAuth no navegador do sistema
 * (forceOauthInBrowser=false explícito — a prop vence a configuração
 * da API) e fica modal no celular (allowFullscreen=false). O que não
 * dá para pular sem custo: a tela de termos do widget e o
 * login/autorização na conta Meu Pluggy (parte do fluxo gratuito);
 * o popup de OAuth nasce dentro do iframe do widget e no Safari do
 * iPhone pode virar outra guia — não há prop para forçar mesma janela
 * no SDK instalado, e o pai não intercepta window.open cross-origin.
 *   2. onSuccess `{ item }` → POST /api/pluggy/items salva o itemId
 *      (com o nome do banco) → POST /api/pluggy/sync traz contas,
 *      transações, faturas e parcelas. O andamento aparece num cartão
 *      centralizado no mesmo host; o desfecho vai pelo toast branco.
 *   3. onError/onClose sem sucesso → toast amigável, nenhuma conexão
 *      é criada nem contada, e nenhuma mensagem fica presa na bandeja.
 */
type Phase = 'idle' | 'token' | 'saving' | 'syncing' | 'done' | 'error';

const DEFAULT_BUTTON_CLASS =
  'min-h-[48px] rounded-[12px] bg-[var(--cyan)] px-5 font-semibold text-[15px] text-[#04222b] transition hover:brightness-110 disabled:opacity-60';

export default function PluggyConnectLauncher({
  label = 'Conectar via Open Finance',
  disabled = false,
  onConnected,
  onToast,
  onModalOpen,
  buttonClassName = DEFAULT_BUTTON_CLASS,
}: {
  label?: string;
  disabled?: boolean;
  onConnected?: () => void | Promise<void>;
  /** Toast branco do shell — desfecho de cancelar/erro/sucesso. */
  onToast?: (msg: string) => void;
  /** Chamado quando o modal abre (a bandeja fecha atrás dele). */
  onModalOpen?: () => void;
  buttonClassName?: string;
}) {
  const [connectToken, setConnectToken] = useState<string | null>(null);
  const [selectedConnectorId, setSelectedConnectorId] = useState<number | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>('idle');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [lastItemId, setLastItemId] = useState<string | null>(null);
  const [portalEl, setPortalEl] = useState<Element | null>(null);
  // true quando onSuccess/onError já tratou o fechamento do widget (o
  // onClose dispara depois do onSuccess — sem isto ele apagaria o estado).
  const handledRef = useRef(false);

  const notify = (msg: string) => {
    if (onToast) onToast(msg);
    else setStatusMsg(msg);
  };

  // O host do modal vive no `.v2.device` (portal), nunca dentro da
  // sheet/overlay com transform — ver o comentário do topo.
  const openHost = () => {
    setPortalEl(document.querySelector('.v2.device') ?? document.body);
    onModalOpen?.();
  };

  async function handleConnect() {
    handledRef.current = false;
    setLastItemId(null);
    setStatusMsg(null);
    setPhase('token');
    try {
      const res = await fetch('/api/pluggy/connect-token', { method: 'POST' });
      const data = (await res.json()) as {
        accessToken?: string;
        selectedConnectorId?: number;
        error?: string;
      };
      if (!res.ok || !data.accessToken) {
        setPhase('idle');
        // O erro da API (ex.: detalhe de credencial) não vai à tela;
        // só a mensagem amigável conhecida passa.
        notify(
          isFriendlyErrorMessage(data.error ?? '')
            ? data.error!
            : 'Não foi possível conectar ao banco agora. Tente de novo.',
        );
        return;
      }
      openHost();
      setSelectedConnectorId(data.selectedConnectorId);
      setConnectToken(data.accessToken);
    } catch {
      setPhase('idle');
      notify('Não foi possível falar com o servidor. Tente novamente.');
    }
  }

  async function runSync(itemId: string): Promise<boolean> {
    setPhase('syncing');
    setStatusMsg('Sincronizando contas, faturas e parcelas… Isso pode levar alguns segundos.');
    try {
      const res = await fetch('/api/pluggy/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId }),
      });
      if (!res.ok) throw new Error('sync');
      setPhase('done');
      setStatusMsg(null);
      return true;
    } catch {
      setPhase('error');
      setStatusMsg(
        'Conta conectada e salva, mas não foi possível sincronizar agora. ' +
          'Você pode tentar sincronizar novamente.',
      );
      return false;
    }
  }

  async function handleSuccess(data: { item: { id: string; connector?: { name?: string } | null } }) {
    handledRef.current = true;
    const item = data.item;
    setConnectToken(null);
    setLastItemId(item.id);
    setPhase('saving');
    setStatusMsg('Conexão criada no banco. Salvando…');
    try {
      const res = await fetch('/api/pluggy/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: item.id,
          connectorName: item.connector?.name,
          status: 'ACTIVE',
        }),
      });
      if (!res.ok) throw new Error('save');
      const ok = await runSync(item.id);
      if (ok) {
        setPhase('idle');
        setLastItemId(null);
        if (onConnected) await onConnected();
        else notify('Conta conectada e sincronizada.');
      }
    } catch {
      setPhase('idle');
      setStatusMsg(null);
      setLastItemId(null);
      notify('A conexão foi criada no banco, mas não consegui salvá-la aqui. Tente conectar novamente.');
    }
  }

  function handleWidgetError() {
    handledRef.current = true;
    setConnectToken(null);
    setPhase('idle');
    // A mensagem do widget pode ser técnica — não vai à tela.
    notify('Não foi possível concluir a conexão. Tente de novo.');
  }

  function handleWidgetClose() {
    if (handledRef.current) return; // onSuccess/onError já trataram.
    setConnectToken(null);
    setPhase('idle');
    notify('Conexão cancelada — nenhuma conta foi conectada.');
  }

  const busy = phase === 'token' || phase === 'saving' || phase === 'syncing';
  const buttonLabel =
    phase === 'token'
      ? 'Preparando conexão…'
      : phase === 'saving'
        ? 'Salvando conexão…'
        : phase === 'syncing'
          ? 'Sincronizando…'
          : label;

  // Host do modal: widget aberto, ou cartão de andamento/retentativa.
  const hostOpen =
    connectToken !== null || phase === 'saving' || phase === 'syncing' ||
    (phase === 'error' && lastItemId !== null);

  return (
    <div>
      <button
        type="button"
        onClick={handleConnect}
        disabled={disabled || busy || connectToken !== null}
        className={buttonClassName}
      >
        {buttonLabel}
      </button>

      {!onToast && statusMsg && !hostOpen && (
        <p className="mt-3 rounded-[10px] border border-[var(--line-soft)] bg-[var(--panel2)] px-3 py-2 text-[13.5px] leading-relaxed text-[var(--muted)]">
          {statusMsg}
        </p>
      )}

      {hostOpen &&
        portalEl &&
        createPortal(
          <div className="connect-host" role="dialog" aria-label="Conectar via Open Finance">
            <div className="connect-backdrop" aria-hidden />
            {connectToken ? (
              <PluggyConnect
                {...buildPluggyConnectProps({
                  connectToken,
                  selectedConnectorId,
                  includeSandbox: process.env.NODE_ENV !== 'production',
                })}
                onSuccess={(data) => void handleSuccess(data)}
                onError={() => handleWidgetError()}
                onClose={handleWidgetClose}
                onLoadError={(error) => {
                  // Fechar o widget ainda carregando rejeita o init
                  // com "Component closed": isso é cancelamento, não
                  // falha de carga — o toast tem que dizer a verdade.
                  const closed =
                    error instanceof Error && /closed/i.test(error.message);
                  handledRef.current = true;
                  setConnectToken(null);
                  setPhase('idle');
                  notify(
                    closed
                      ? 'Conexão cancelada — nenhuma conta foi conectada.'
                      : 'Não foi possível carregar a conexão com o banco. Tente de novo.',
                  );
                }}
              />
            ) : (
              <div className="connect-status">
                {(phase === 'saving' || phase === 'syncing') && (
                  <span className="connect-spin" aria-hidden="true" />
                )}
                <p>{statusMsg}</p>
                {phase === 'error' && lastItemId && (
                  <div style={{ display: 'flex', gap: 10, width: '100%' }}>
                    <button
                      type="button"
                      className="cta ghosty"
                      style={{ flex: 1 }}
                      onClick={() => {
                        setPhase('idle');
                        setStatusMsg(null);
                        setLastItemId(null);
                      }}
                    >
                      Fechar
                    </button>
                    <button
                      type="button"
                      className="cta"
                      style={{ flex: 1.4 }}
                      onClick={async () => {
                        const ok = await runSync(lastItemId);
                        if (ok) {
                          setPhase('idle');
                          setLastItemId(null);
                          if (onConnected) await onConnected();
                          else notify('Conta conectada e sincronizada.');
                        }
                      }}
                    >
                      Sincronizar novamente
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>,
          portalEl,
        )}
    </div>
  );
}
