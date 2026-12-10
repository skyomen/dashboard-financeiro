'use client';

/**
 * Login — visual da versão 2 (Fase 1) + brand Settle (§7): logo do Claude,
 * tagline aprovada e degradê petróleo (momento de marca). SÓ o visual
 * mudou: o fluxo é o mesmo (POST /api/auth/login, cookie de sessão
 * httpOnly, `next`).
 */
import { FormEvent, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { SETTLE_LOGO_CREME_SVG } from '@/components/v2/logo';
import { isFriendlyErrorMessage } from '@/lib/friendly-error';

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
        setError(
          isFriendlyErrorMessage(data.error ?? '')
            ? data.error!
            : 'Não foi possível entrar.',
        );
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
    <div className="v2 v2-login">
      <div className="bg-layer bg-brand on" />
      <main className="v2-login-inner">
        <span
          className="v2-login-logo"
          role="img"
          aria-label="Settle"
          dangerouslySetInnerHTML={{ __html: SETTLE_LOGO_CREME_SVG }}
        />
        <p className="v2-login-tagline">Suas contas, resolvidas.</p>
        <p className="v2-login-sub">Este painel é privado. Digite sua senha para continuar.</p>
        <form onSubmit={onSubmit} className="card v2-login-form">
          <label htmlFor="password">Senha</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
            placeholder="Sua senha"
            className="v2-login-input"
          />
          {error && (
            <p className="v2-login-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className="pill-btn v2-login-cta">
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <p className="v2-login-foot">Acesso protegido por senha · sessão em cookie httpOnly</p>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
