'use client';

import { useCallback, useEffect, useState } from 'react';
import PluggyConnectLauncher from '@/components/PluggyConnectLauncher';
import type { PluggyItemRecord } from '@/lib/db/repository';

/**
 * Integração Pluggy na página de Cartões — conectar cartões de crédito.
 *
 * Mostra o botão de ação "Conectar novo cartão", quantas conexões já foram
 * realizadas e quantas conexões gratuitas ainda restam (limite de 5 do plano
 * gratuito da Pluggy), e a lista das conexões já realizadas.
 *
 * O botão abre o widget Pluggy Connect (ver PluggyConnectLauncher): só
 * quando o onSuccess salvar o itemId é que a conexão existe — sem itemId
 * salvo, o contador fica em 0 de 5 e a lista vazia. O contador lê GET
 * /api/pluggy/items, que devolve os itens salvos no repositório; quando
 * houver itens, o uso reflete o real e o botão trava ao atingir o limite
 * gratuito.
 */
const FREE_LIMIT = 5;

type ItemsResponse = { items?: PluggyItemRecord[]; error?: string };

function formatDate(value: string | Date): string {
  return new Date(value).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function PluggyConnections() {
  const [items, setItems] = useState<PluggyItemRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadItems = useCallback(async () => {
    try {
      const res = await fetch('/api/pluggy/items');
      const data = (await res.json()) as ItemsResponse;
      if (res.ok) setItems(data.items ?? []);
    } catch {
      // Sem conexões listadas — a seção mostra o estado vazio.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const used = items.length;
  const remaining = Math.max(0, FREE_LIMIT - used);
  const full = remaining === 0;

  return (
    <section className="panel mb-4" aria-label="Integração Pluggy — conectar cartões">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Conectar cartões via Pluggy</h2>
        <span className="font-mono text-[12.5px] text-[var(--faint)]">Open Finance · somente leitura</span>
      </div>
      <p className="mb-4 text-[14px] leading-relaxed text-[var(--muted)]">
        Conecte seus cartões de crédito para trazer faturas, limites e parcelas reais para o dashboard.
        A autorização acontece no site do seu banco — a senha do banco nunca passa por aqui.
      </p>

      {/* ── Contador de conexões gratuitas ── */}
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-[12px] border border-[var(--line-soft)] bg-[var(--panel2)] px-4 py-3">
        <div className="flex items-center gap-2" aria-label={`${used} de ${FREE_LIMIT} conexões gratuitas usadas`}>
          {Array.from({ length: FREE_LIMIT }, (_, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={`h-[10px] w-[10px] rounded-full ${i < used ? 'bg-[var(--cyan)]' : 'border border-[var(--line)] bg-transparent'}`}
            />
          ))}
        </div>
        <p className="m-0 font-mono text-[13.5px] text-[var(--txt)]">
          <b>{used} de {FREE_LIMIT}</b> conexões usadas
        </p>
        <p className="m-0 font-mono text-[13.5px] text-[var(--lime)]">
          {remaining === 0 ? 'Limite gratuito atingido' : `${remaining} ${remaining === 1 ? 'gratuita restante' : 'gratuitas restantes'}`}
        </p>
      </div>

      <PluggyConnectLauncher
        label={full ? 'Limite de conexões atingido' : 'Conectar novo cartão'}
        disabled={full}
        onConnected={loadItems}
      />
      {full && (
        <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--muted)]">
          Você usou as {FREE_LIMIT} conexões gratuitas. Para conectar mais cartões, remova uma conexão
          existente ou faça upgrade do plano na Pluggy.
        </p>
      )}

      {/* ── Conexões já realizadas ── */}
      <div className="mt-5 border-t border-[var(--line-soft)] pt-4">
        <h3 className="mb-2.5 font-mono text-[13px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
          Conexões realizadas
        </h3>
        {loading ? (
          <p className="text-[14px] text-[var(--muted)]">Carregando conexões…</p>
        ) : items.length === 0 ? (
          <p className="text-[14px] leading-relaxed text-[var(--muted)]">
            Nenhum cartão conectado ainda. Quando você conectar o primeiro cartão, ele aparece aqui
            com o banco e a data da conexão.
          </p>
        ) : (
          <ul className="m-0 list-none p-0">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] py-3 last:border-b-0"
              >
                <div>
                  <div className="text-[14.5px] font-semibold">{item.connectorName ?? 'Conexão Pluggy'}</div>
                  <div className="mt-px font-mono text-[12px] text-[var(--faint)]">
                    Conectado em {formatDate(item.createdAt)}
                  </div>
                </div>
                <span
                  className={`rounded-md px-2 py-1 font-mono text-[11.5px] ${
                    item.status === 'ACTIVE'
                      ? 'border border-[rgba(123,196,127,0.4)] bg-[rgba(123,196,127,0.12)] text-[var(--lime)]'
                      : 'border border-[rgba(242,184,75,0.45)] bg-[rgba(242,184,75,0.12)] text-[var(--amber)]'
                  }`}
                >
                  {item.status === 'ACTIVE' ? 'Ativa' : item.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
