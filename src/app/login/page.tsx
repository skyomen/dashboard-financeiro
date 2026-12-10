'use client';

/**
 * Login — visual da versão 2 (Fase 1) + brand Settle (§7): logo do Claude,
 * tagline aprovada e degradê petróleo (momento de marca).
 *
 * Login por usuário (Tarefa 2): "Nome ou e-mail" + senha. O identificador
 * aceita o nome completo cadastrado ou o e-mail, sem diferenciar
 * maiúsculas/minúsculas; a senha é comparada com o hash bcryptjs.
 * A passphrase compartilhada (APP_PASSWORD_HASH) NÃO é mais aceita.
 *
 * Primeiro acesso: quando nenhum usuário tem senha definida
 * (GET /api/auth/setup-status), a tela vira o fluxo de configuração —
 * nome, sobrenome, e-mail, foto (opcional) e a escolha da senha, com as
 * regras exibidas e validadas ao vivo. Depois da primeira senha, este
 * caminho fecha sozinho (POST /api/auth/setup recusa) e só resta o login.
 */
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { SETTLE_LOGO_CREME_SVG } from '@/components/v2/logo';
import { isFriendlyErrorMessage } from '@/lib/friendly-error';
import { isValidEmail, passwordIssues } from '@/lib/auth/password-rules';
import PasswordChecklist from '@/components/v2/PasswordChecklist';
import { fetchSetupStatus, setupAccount } from '@/lib/v2/api';
import { fileToProfilePhoto } from '@/lib/v2/photo';

function friendlyOr(message: string, fallback: string): string {
  return isFriendlyErrorMessage(message) ? message : fallback;
}

function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const [mode, setMode] = useState<'checking' | 'login' | 'setup'>('checking');

  /* ── Login ── */
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  /* ── Primeiro acesso ── */
  const [setupStep, setSetupStep] = useState<1 | 2>(1);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSetupStatus()
      .then((st) => {
        if (cancelled) return;
        setMode(st.needsSetup ? 'setup' : 'login');
      })
      .catch(() => {
        if (cancelled) return;
        // Sem resposta (banco fora / migração pendente): mostra o login
        // normal; o erro amigável aparece só na tentativa de entrar.
        setMode('login');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password: loginPassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(friendlyOr(data.error ?? '', 'Não foi possível entrar.'));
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

  const onPhotoFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await fileToProfilePhoto(file);
      if (!dataUrl) {
        setError('Escolha um arquivo de imagem.');
        return;
      }
      setPhotoUrl(dataUrl);
      setError(null);
    } catch {
      setError('Não foi possível ler essa foto. Tente outra imagem.');
    }
  };

  function goSetupStep2(e: FormEvent) {
    e.preventDefault();
    if (!firstName.trim()) {
      setError('Informe seu nome.');
      return;
    }
    if (!lastName.trim()) {
      setError('Informe seu sobrenome.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Informe um e-mail válido.');
      return;
    }
    setError(null);
    setSetupStep(2);
  }

  async function onSetupSubmit(e: FormEvent) {
    e.preventDefault();
    if (passwordIssues(password).length > 0) {
      setError(
        `A senha precisa ter: ${passwordIssues(password)
          .map((r) => r.label.toLowerCase())
          .join(', ')}.`,
      );
      return;
    }
    if (password !== passwordConfirm) {
      setError('As senhas não coincidem.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setupAccount({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        photoUrl,
        password,
        passwordConfirm,
      });
      router.push('/');
      router.refresh();
    } catch (err) {
      setError(
        friendlyOr(
          err instanceof Error ? err.message : '',
          'Não foi possível concluir a configuração. Tente de novo.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  const setupPasswordValid =
    password.length > 0 && passwordIssues(password).length === 0 && password === passwordConfirm;

  const initial = firstName.trim().charAt(0).toUpperCase() || '?';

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

        {mode === 'checking' && (
          <p className="v2-login-sub">Carregando…</p>
        )}

        {mode === 'login' && (
          <>
            <p className="v2-login-sub">
              Este painel é privado. Entre com seu nome ou e-mail e sua senha.
            </p>
            <form onSubmit={onLoginSubmit} className="card v2-login-form">
              <label htmlFor="identifier">Nome ou e-mail</label>
              <input
                id="identifier"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                autoFocus
                required
                placeholder="Seu nome completo ou e-mail"
                className="v2-login-input"
              />
              <label htmlFor="password">Senha</label>
              <input
                id="password"
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                autoComplete="current-password"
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
          </>
        )}

        {mode === 'setup' && (
          <>
            <p className="v2-login-sub">
              {setupStep === 1
                ? 'Primeiro acesso: configure sua conta para entrar.'
                : 'Agora escolha uma senha para sua conta.'}
            </p>
            {setupStep === 1 ? (
              <form onSubmit={goSetupStep2} className="card v2-login-form">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
                  <span
                    className="avatar"
                    style={{ width: 52, height: 52, fontSize: 22, flexShrink: 0 }}
                    aria-hidden
                  >
                    {photoUrl ? (
                      <img className="profile-img" src={photoUrl} alt="" />
                    ) : (
                      initial
                    )}
                  </span>
                  <span style={{ fontSize: 13.5, color: 'var(--ink-72)', lineHeight: 1.5 }}>
                    Sua foto aparece no topo do app.
                    <br />
                    <button
                      type="button"
                      onClick={() => galleryRef.current?.click()}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'var(--ink-72)',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        fontSize: 13.5,
                      }}
                    >
                      Escolher da galeria
                    </button>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => cameraRef.current?.click()}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'var(--ink-72)',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        fontSize: 13.5,
                      }}
                    >
                      Tirar foto
                    </button>
                    {photoUrl && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() => setPhotoUrl(null)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: 'var(--ink-72)',
                            textDecoration: 'underline',
                            cursor: 'pointer',
                            fontSize: 13.5,
                          }}
                        >
                          Remover
                        </button>
                      </>
                    )}
                  </span>
                </div>
                <input
                  ref={galleryRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    void onPhotoFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={cameraRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  hidden
                  onChange={(e) => {
                    void onPhotoFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <label htmlFor="firstName">Nome</label>
                <input
                  id="firstName"
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                  autoFocus
                  required
                  placeholder="Seu nome"
                  className="v2-login-input"
                />
                <label htmlFor="lastName">Sobrenome</label>
                <input
                  id="lastName"
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                  required
                  placeholder="Seu sobrenome"
                  className="v2-login-input"
                />
                <label htmlFor="email">E-mail</label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  placeholder="voce@email.com"
                  className="v2-login-input"
                />
                {error && (
                  <p className="v2-login-error" role="alert">
                    {error}
                  </p>
                )}
                <button type="submit" className="pill-btn v2-login-cta">
                  Continuar
                </button>
              </form>
            ) : (
              <form onSubmit={onSetupSubmit} className="card v2-login-form">
                <label htmlFor="new-password">Senha</label>
                <input
                  id="new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  autoFocus
                  required
                  placeholder="Crie sua senha"
                  className="v2-login-input"
                />
                <PasswordChecklist password={password} />
                <label htmlFor="new-password-confirm" style={{ marginTop: 12 }}>
                  Confirmar senha
                </label>
                <input
                  id="new-password-confirm"
                  type="password"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  autoComplete="new-password"
                  required
                  placeholder="Repita a senha"
                  className="v2-login-input"
                />
                {passwordConfirm.length > 0 && password !== passwordConfirm && (
                  <p className="v2-login-error" role="alert">
                    As senhas não coincidem.
                  </p>
                )}
                {error && (
                  <p className="v2-login-error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy || !setupPasswordValid}
                  className="pill-btn v2-login-cta"
                >
                  {busy ? 'Criando sua conta…' : 'Criar senha e entrar'}
                </button>
                <button
                  type="button"
                  className="pill-btn v2-login-cta"
                  style={{ marginTop: 8, opacity: 0.75 }}
                  onClick={() => setSetupStep(1)}
                >
                  Voltar
                </button>
              </form>
            )}
          </>
        )}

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
