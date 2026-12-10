'use client';

import { useRef, useState } from 'react';
import { isFriendlyErrorMessage } from '@/lib/friendly-error';
import dynamic from 'next/dynamic';

// O SDK do widget (zoid) toca em `window` no import — não pode ser
// avaliado no servidor durante a pré-renderização da página. Carrega só
// no navegador, quando o usuário abre o widget.
const PluggyConnect = dynamic(() => import('react-pluggy-connect').then((m) => m.PluggyConnect), {
  ssr: false,
});

/**
 * Botão + widget Pluggy Connect, usado pela tela de Cartões v2 (CardsV2):
 * o fluxo abre o widget e termina do mesmo jeito para o add manual e o
 * add via OpenFinance.
 *
 * Fluxo (nada aqui finge conexão antes do onSuccess):
 *   1. Clique → POST /api/pluggy/connect-token (só o servidor vê o
 *      CLIENT_ID/CLIENT_SECRET; o frontend só recebe o accessToken, válido
 *      30 min) → abre o widget com `includeSandbox` em dev.
 *   2. onSuccess `{ item }` → POST /api/pluggy/items salva o itemId (com
 *      o nome do banco) → POST /api/pluggy/sync traz contas, transações,
 *      faturas e parcelas.
 *   3. onError/onClose sem sucesso → mensagem honesta, nenhuma conexão é
 *      criada nem contada.
 *
 * `includeSandbox` é true fora de produção (bancos de teste da Pluggy).
 */
type Phase = 'idle' | 'token' | 'saving' | 'syncing' | 'done' | 'error';

const DEFAULT_BUTTON_CLASS =
  'min-h-[48px] rounded-[12px] bg-[var(--cyan)] px-5 font-semibold text-[15px] text-[#04222b] transition hover:brightness-110 disabled:opacity-60';

export default function PluggyConnectLauncher({
  label = 'Conectar conta bancária',
  disabled = false,
  onConnected,
  buttonClassName = DEFAULT_BUTTON_CLASS,
}: {
  label?: string;
  disabled?: boolean;
  onConnected?: () => void | Promise<void>;
  buttonClassName?: string;
}) {
  const [connectToken, setConnectToken] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [lastItemId, setLastItemId] = useState<string | null>(null);
  // true quando onSuccess/onError já tratou o fechamento do widget (o
  // onClose dispara depois do onSuccess — sem isto ele apagaria a mensagem).
  const handledRef = useRef(false);

  async function handleConnect() {
    handledRef.current = false;
    setLastItemId(null);
    setMessage(null);
    setPhase('token');
    try {
      const res = await fetch('/api/pluggy/connect-token', { method: 'POST' });
      const data = (await res.json()) as { accessToken?: string; error?: string };
      if (!res.ok || !data.accessToken) {
        setPhase('error');
        // Item 14: o erro da API (ex.: detalhe de credencial) não vai à
        // tela; só a mensagem amigável conhecida passa.
        setMessage(
          isFriendlyErrorMessage(data.error ?? '')
            ? data.error!
            : 'Não foi possível conectar ao banco agora. Tente de novo.',
        );
        return;
      }
      setConnectToken(data.accessToken);
    } catch {
      setPhase('error');
      setMessage('Não foi possível falar com o servidor. Tente novamente.');
    }
  }

  async function runSync(itemId: string): Promise<boolean> {
    setPhase('syncing');
    setMessage('Sincronizando contas, faturas e parcelas… Isso pode levar alguns segundos.');
    try {
      const res = await fetch('/api/pluggy/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPhase('error');
        setMessage(
          'Conta conectada e salva, mas não foi possível sincronizar agora. ' +
            'Você pode tentar sincronizar novamente abaixo.',
        );
        return false;
      }
      setPhase('done');
      setMessage('Conta conectada e sincronizada. Os dados reais já aparecem no dashboard.');
      return true;
    } catch {
      setPhase('error');
      setMessage(
        'Conta conectada e salva, mas não foi possível sincronizar agora. ' +
          'Você pode tentar sincronizar novamente abaixo.',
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
    setMessage('Conexão criada no banco. Salvando…');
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
      const saved = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPhase('error');
        setMessage(
          'A conexão foi criada no banco, mas não consegui salvá-la aqui. ' +
            'Feche e tente conectar novamente.',
        );
        return;
      }
      const ok = await runSync(item.id);
      if (ok) await onConnected?.();
    } catch {
      setPhase('error');
      setMessage(
        'A conexão foi criada no banco, mas não consegui salvá-la aqui. ' +
          'Feche e tente conectar novamente.',
      );
    }
  }

  function handleWidgetError(_error: { message: string }) {
    handledRef.current = true;
    setConnectToken(null);
    setPhase('error');
    // Item 14: a mensagem do widget pode ser técnica — não vai à tela.
    setMessage('Não foi possível concluir a conexão. Tente de novo.');
  }

  function handleWidgetClose() {
    if (handledRef.current) return; // onSuccess/onError já trataram.
    setConnectToken(null);
    setPhase('idle');
    setMessage('Conexão cancelada — nenhuma conta foi conectada.');
  }

  const busy = phase === 'token' || phase === 'saving' || phase === 'syncing';
  const buttonLabel =
    phase === 'token'
      ? 'Gerando token…'
      : phase === 'saving'
        ? 'Salvando conexão…'
        : phase === 'syncing'
          ? 'Sincronizando…'
          : label;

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

      {phase === 'error' && lastItemId && (
        <button
          type="button"
          onClick={() => void runSync(lastItemId)}
          disabled={busy}
          className="ml-2 min-h-[48px] rounded-[12px] border border-[var(--line)] px-5 font-semibold text-[15px] text-[var(--txt)] transition hover:brightness-110 disabled:opacity-60"
        >
          Sincronizar novamente
        </button>
      )}

      {message && (
        <p className="mt-3 rounded-[10px] border border-[var(--line-soft)] bg-[var(--panel2)] px-3 py-2 text-[13.5px] leading-relaxed text-[var(--muted)]">
          {message}
        </p>
      )}

      {connectToken && (
        <PluggyConnect
          connectToken={connectToken}
          includeSandbox={process.env.NODE_ENV !== 'production'}
          language="pt-BR"
          onSuccess={(data) => void handleSuccess(data)}
          onError={(error) => handleWidgetError(error)}
          onClose={handleWidgetClose}
          onLoadError={(error) => {
            handledRef.current = true;
            setConnectToken(null);
            setPhase('error');
            setMessage('Não foi possível carregar a conexão com o banco. Tente de novo.');
          }}
        />
      )}
    </div>
  );
}
