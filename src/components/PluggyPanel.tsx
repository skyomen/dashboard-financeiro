'use client';

import { useState } from 'react';

/**
 * Painel de conexão com a Pluggy.
 * Hoje só verifica se o backend está configurado e gera um connect token.
 * TODO (próxima IA): ligar o widget Pluggy Connect (react-pluggy-connect)
 * com o token e salvar o itemId devolvido no onSuccess — ver README.
 */
export default function PluggyPanel() {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleConnect() {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch('/api/pluggy/connect-token', { method: 'POST' });
      const data = (await res.json()) as { accessToken?: string; error?: string };
      if (!res.ok || !data.accessToken) {
        setStatus(data.error || 'Pluggy não configurada. Defina PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET.');
        return;
      }
      setStatus(
        'Token gerado (válido por 30 min). Próximo passo: abrir o widget Pluggy Connect com este token e salvar o itemId — ainda não ligado (TODO no README).',
      );
    } catch {
      setStatus('Não foi possível falar com o servidor. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Conexão com bancos (Pluggy)">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[17px] font-bold">Conectar bancos (Pluggy)</h2>
        <span className="font-mono text-[12.5px] text-[var(--faint)]">Open Finance · somente leitura</span>
      </div>
      <p className="mb-4 text-[14px] leading-relaxed text-[var(--muted)]">
        Conecte seus bancos e cartões para trazer saldos, faturas e parcelas reais para o dashboard. A
        autorização acontece no site do seu banco — a senha do banco nunca passa por aqui.
      </p>
      <button
        type="button"
        onClick={handleConnect}
        disabled={busy}
        className="min-h-[48px] rounded-[12px] bg-[var(--cyan)] px-5 font-semibold text-[15px] text-[#04222b] transition hover:brightness-110 disabled:opacity-60"
      >
        {busy ? 'Gerando token…' : 'Conectar conta bancária'}
      </button>
      {status && (
        <p className="mt-3 rounded-[10px] border border-[var(--line-soft)] bg-[var(--panel2)] px-3 py-2 text-[13.5px] leading-relaxed text-[var(--muted)]">
          {status}
        </p>
      )}
    </section>
  );
}
