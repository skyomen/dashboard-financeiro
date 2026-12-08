'use client';

import { addMonths, monthLabel } from '@/lib/month';

interface Props {
  month: string; // 'YYYY-MM'
  onChange: (month: string) => void;
}

/** Navegação de mês: setas + seletor nativo (bom no mobile). */
export default function MonthSelector({ month, onChange }: Props) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(addMonths(month, -1))}
        aria-label="Mês anterior"
        className="flex min-h-[50px] min-w-[50px] items-center justify-center rounded-[14px] border border-[var(--line)] bg-[var(--panel)] text-[var(--txt)] backdrop-blur transition hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
      >
        ‹
      </button>
      <label className="sr-only" htmlFor="month-input">
        Selecionar mês
      </label>
      <input
        id="month-input"
        type="month"
        value={month}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
        className="min-h-[50px] flex-1 rounded-[14px] border border-[var(--line)] bg-[var(--panel)] px-3 font-mono text-[14px] font-semibold text-[var(--txt)] backdrop-blur [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-[var(--cyan)]"
        aria-label={`Mês selecionado: ${monthLabel(month)}`}
      />
      <button
        type="button"
        onClick={() => onChange(addMonths(month, 1))}
        aria-label="Próximo mês"
        className="flex min-h-[50px] min-w-[50px] items-center justify-center rounded-[14px] border border-[var(--line)] bg-[var(--panel)] text-[var(--txt)] backdrop-blur transition hover:border-[var(--cyan)] hover:text-[var(--cyan)]"
      >
        ›
      </button>
    </div>
  );
}
