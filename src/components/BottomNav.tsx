'use client';

/** Navegação inferior fixa — só no mobile. Alvos grandes, sem overflow. */
const LINKS = [
  { href: '#visao-geral', label: 'Visão geral', icon: '▦' },
  { href: '#cartoes', label: 'Cartões', icon: '▭' },
  { href: '#parcelas', label: 'Parcelas', icon: '◐' },
  { href: '#contas-fixas', label: 'Contas', icon: '▤' },
  { href: '#projecao', label: 'Projeção', icon: '↗' },
];

export default function BottomNav() {
  return (
    <nav
      aria-label="Navegação do dashboard"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line-soft)] bg-[var(--bg2)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-5">
        {LINKS.map((l) => (
          <li key={l.href}>
            <a
              href={l.href}
              className="flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[var(--muted)] transition hover:text-[var(--cyan)] active:text-[var(--cyan)]"
            >
              <span aria-hidden="true" className="text-[18px] leading-none">
                {l.icon}
              </span>
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
