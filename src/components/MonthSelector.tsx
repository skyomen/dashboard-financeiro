'use client';

import { useEffect, useMemo, useRef } from 'react';
import { addMonths, monthShort, parseMonthKey } from '@/lib/month';

interface Props {
  month: string; // 'YYYY-MM'
  onChange: (month: string) => void;
}

const BACK_MONTHS = 12; // meses para trás
const FORWARD_MONTHS = 60; // horizonte da projeção para frente

/**
 * Seletor de mês: setas ±1 + barra de rolagem horizontal contínua com os
 * meses de vários anos e separador anual. O mês selecionado rola para o
 * centro da faixa sozinho, inclusive no celular (rolagem por toque).
 */
export default function MonthSelector({ month, onChange }: Props) {
  const stripRef = useRef<HTMLDivElement>(null);

  // Janela ancorada no mês selecionado: 12 para trás, 60 para frente.
  const months = useMemo(() => {
    const list: string[] = [];
    for (let i = -BACK_MONTHS; i <= FORWARD_MONTHS; i++) {
      list.push(addMonths(month, i));
    }
    return list;
  }, [month]);

  // Mantém o mês selecionado sempre visível no centro da faixa.
  useEffect(() => {
    const strip = stripRef.current;
    const selected = strip?.querySelector<HTMLElement>('[data-selected="true"]');
    if (strip && selected) {
      strip.scrollTo({ left: selected.offsetLeft - strip.clientWidth / 2 + selected.clientWidth / 2, behavior: 'smooth' });
    }
  }, [month]);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(addMonths(month, -1))}
        aria-label="Mês anterior"
        className="flex min-h-[50px] min-w-[50px] flex-none items-center justify-center rounded-[14px] border border-[var(--line)] bg-[var(--panel)] text-[var(--txt)] backdrop-blur transition hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
      >
        ‹
      </button>

      <div
        ref={stripRef}
        role="listbox"
        aria-label="Selecionar mês"
        aria-orientation="horizontal"
        className="flex min-h-[50px] min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {months.map((m) => {
          const { year, monthIndex0 } = parseMonthKey(m);
          const isFirstOfYear = monthIndex0 === 0;
          const selected = m === month;
          return (
            <span key={m} className="flex flex-none items-center gap-1">
              {isFirstOfYear && (
                <span
                  aria-hidden="true"
                  className="mr-1 flex-none rounded-full border border-[var(--line)] bg-[var(--panel2)] px-2 py-1 font-mono text-[11px] font-bold tracking-wide text-[var(--muted)]"
                >
                  {year}
                </span>
              )}
              <button
                type="button"
                role="option"
                aria-selected={selected}
                data-selected={selected || undefined}
                onClick={() => onChange(m)}
                aria-label={`${monthShort(m)} de ${year}${selected ? ' (selecionado)' : ''}`}
                className={`flex-none rounded-[10px] px-2.5 py-1.5 font-mono text-[13px] font-semibold transition ${
                  selected
                    ? 'bg-[var(--cyan)] text-white shadow-[0_2px_12px_rgba(86,182,232,0.45)]'
                    : 'text-[var(--muted)] hover:bg-[var(--panel2)] hover:text-[var(--txt)]'
                }`}
              >
                {monthShort(m)}
              </button>
            </span>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => onChange(addMonths(month, 1))}
        aria-label="Próximo mês"
        className="flex min-h-[50px] min-w-[50px] flex-none items-center justify-center rounded-[14px] border border-[var(--line)] bg-[var(--panel)] text-[var(--txt)] backdrop-blur transition hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
      >
        ›
      </button>
    </div>
  );
}
