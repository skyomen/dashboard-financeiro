'use client';

import PluggyConnectLauncher from '@/components/PluggyConnectLauncher';

/**
 * Painel de conexão com a Pluggy.
 * Abre o widget Pluggy Connect com um connect token gerado no backend; no
 * onSuccess o itemId é salvo e o sync é disparado (ver
 * PluggyConnectLauncher). Nada aqui finge conexão antes do onSuccess.
 */
export default function PluggyPanel() {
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
      <PluggyConnectLauncher label="Conectar conta bancária" />
    </section>
  );
}
