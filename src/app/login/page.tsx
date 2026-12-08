'use client';

import { FormEvent, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || 'Não foi possível entrar.');
        return;
      }
      router.push(search.get('next') || '/');
      router.refresh();
    } catch {
      setError('Não foi possível falar com o servidor. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative z-[1] mx-auto flex min-h-screen max-w-[420px] flex-col justify-center px-5 py-10">
      <h1 className="text-[32px] font-extrabold tracking-[-0.02em]">
        Dashboard <span className="text-[var(--cyan)]">Financeiro</span>
      </h1>
      <p className="mt-2 text-[15px] text-[var(--muted)]">
        Este painel é privado. Digite sua senha para continuar.
      </p>
      <form onSubmit={onSubmit} className="panel mt-6">
        <label htmlFor="password" className="mb-2 block font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
          Senha
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
          required
          className="min-h-[52px] w-full rounded-[12px] border border-[var(--line)] bg-[var(--panel2)] px-4 text-[16px] text-[var(--txt)] focus-visible:outline-2 focus-visible:outline-[var(--cyan)]"
        />
        {error && (
          <p className="mt-3 text-[14px] text-[var(--rose)]" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="mt-4 min-h-[52px] w-full rounded-[12px] bg-[var(--cyan)] font-semibold text-[16px] text-[#04222b] transition hover:brightness-110 disabled:opacity-60"
        >
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <p className="mt-4 text-center text-[13px] text-[var(--faint)]">
        Acesso protegido por senha · sessão em cookie httpOnly
      </p>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
