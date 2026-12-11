'use client';

/**
 * Seletor de categoria (rodada 3, entrega 2 — tarefa 10): lista com
 * ícones + busca, sem digitar livre. Expande inline dentro da sheet
 * (sem sheet aninhada/empilhamento novo). Usado no Adicionar e na
 * edição de lançamento.
 */
import { useMemo, useState } from 'react';
import { filterCategories } from '@/lib/categories';
import { categoryIcon, IconCheck } from './icons';

export interface CategoryPickerProps {
  id?: string;
  value: string;
  options: string[];
  onChange: (category: string) => void;
  /** Mostra o selo discreto "sugerida" ao lado do nome. */
  suggested?: boolean;
}

export default function CategoryPicker({
  id,
  value,
  options,
  onChange,
  suggested = false,
}: CategoryPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => filterCategories(options, query), [options, query]);
  const { Icon } = categoryIcon(value);

  return (
    <div className="cat-picker">
      <button
        type="button"
        id={id}
        className="cat-picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
      >
        <span className="cat-picker-ic" aria-hidden>
          <Icon />
        </span>
        <span className="cat-picker-name">{value || 'Escolha a categoria'}</span>
        {suggested && <span className="cat-suggested">sugerida</span>}
        <span className="cat-picker-chev" aria-hidden>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div className="cat-picker-panel">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar categoria…"
            aria-label="Buscar categoria"
            autoComplete="off"
          />
          <div className="cat-picker-list" role="listbox" aria-label="Categorias">
            {filtered.length === 0 ? (
              <p className="cat-picker-empty">Nenhuma categoria com esse nome.</p>
            ) : (
              filtered.map((c) => {
                const { Icon: CatIcon } = categoryIcon(c);
                const selected = c === value;
                return (
                  <button
                    key={c}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`cat-picker-row${selected ? ' on' : ''}`}
                    onClick={() => {
                      onChange(c);
                      setOpen(false);
                      setQuery('');
                    }}
                  >
                    <span className="cat-picker-ic" aria-hidden>
                      <CatIcon />
                    </span>
                    <span className="cat-picker-name">{c}</span>
                    {selected && (
                      <span className="cat-picker-check" aria-hidden>
                        <IconCheck />
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
