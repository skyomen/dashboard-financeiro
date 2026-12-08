'use client';

import { useEffect, useState } from 'react';

/**
 * Alterna claro/escuro e persiste em localStorage + cookie (o cookie permite
 * que o servidor já sirva o tema certo no primeiro acesso).
 */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    const saved = document.documentElement.getAttribute('data-theme');
    if (saved === 'light' || saved === 'dark') setTheme(saved);
  }, []);

  function toggle() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    document.documentElement.style.colorScheme = next;
    localStorage.setItem('df-theme', next);
    document.cookie = `df-theme=${next}; Path=/; Max-Age=${365 * 24 * 60 * 60}; SameSite=Lax`;
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={theme === 'light'}
      aria-label={theme === 'light' ? 'Mudar para tema escuro' : 'Mudar para tema claro'}
      title="Alternar tema claro / escuro"
      className="inline-flex min-h-[50px] items-center gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--panel)] px-4 font-semibold text-[14.5px] text-[var(--txt)] backdrop-blur transition hover:border-[var(--cyan)] hover:text-[var(--cyan)] focus-visible:outline-2 focus-visible:outline-[var(--cyan)]"
    >
      {theme === 'light' ? (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      ) : (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      )}
      <span className="leading-none">{theme === 'light' ? 'Escuro' : 'Claro'}</span>
    </button>
  );
}
