'use client';

import type { Page } from '@/components/Dashboard';

/** Navegação inferior fixa — só no mobile. Troca de página, não de âncora. */
const LINKS: { id: Page; label: string; icon: string }[] = [
  { id: 'visao', label: 'Geral', icon: '▦' },
  { id: 'movimentacoes', label: 'Movim.', icon: '≣' },
  { id: 'projecao', label: 'Projeção', icon: '↗' },
  { id: 'cartoes', label: 'Cartões', icon: '▭' },
  { id: 'parcelas', label: 'Parcelas', icon: '◐' },
  { id: 'contas', label: 'Contas', icon: '▤' },
];

export default function BottomNav({
  page,
  onChange,
}: {
  page: Page;
  onChange: (page: Page) => void;
}) {
  return (
    <nav
      aria-label="Navegação do dashboard"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line-soft)] bg-[var(--bg2)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-6">
        {LINKS.map((l) => {
          const active = l.id === page;
          return (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onChange(l.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[60px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  active ? 'font-semibold text-[var(--cyan)]' : 'text-[var(--muted)] hover:text-[var(--txt)]'
                }`}
              >
                <span aria-hidden="true" className="text-[18px] leading-none">
                  {l.icon}
                </span>
                {l.label}
                {active && <span aria-hidden="true" className="mt-0.5 h-1 w-1 rounded-full bg-[var(--cyan)]" />}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
