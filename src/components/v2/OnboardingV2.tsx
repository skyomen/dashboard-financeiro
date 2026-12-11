'use client';

/**
 * Onboarding do primeiro acesso (Tarefa 2 da rodada de correção).
 *
 * Depois do login e antes da Home: mini cadastro com NOME, SOBRENOME e
 * E-MAIL + foto opcional (mesmos inputs nativos galeria/câmera do Perfil,
 * comprimida no cliente — src/lib/v2/photo.ts — antes de ir para o banco
 * como data URI em users.photoUrl). "Nome de usuário" e "empresa" saíram
 * da tela e do fluxo. O onboarding falso da prévia (PIN de 4 dígitos +
 * Face ID simulado) NÃO foi portado.
 *
 * O botão "Salvar e entrar" leva à ETAPA DE SENHA (nunca entra direto
 * sem ela): o usuário escolhe a senha com as regras exibidas na tela e
 * validadas AO VIVO (checklist visual). Só com a senha válida e
 * confirmada ele acessa — nenhum atalho pula a etapa da senha, nem
 * quando o banco falha (nesse caso, erro amigável e sem entrar). Quando
 * o usuário JÁ tem senha (perfil incompleto, mas senha definida), a
 * etapa da senha não aparece e o botão salva e entra direto.
 *
 * A senha é guardada com hash bcryptjs (users.passwordHash).
 * O componente só some quando o perfil fica completo (nome + sobrenome
 * + e-mail) e há senha definida; o shell decide quando mostrá-lo.
 */
import { useRef, useState } from 'react';
import { fileToProfilePhoto } from '@/lib/v2/photo';
import { isValidEmail, passwordIssues } from '@/lib/auth/password-rules';
import PasswordChecklist from './PasswordChecklist';
import { IconCamera } from './icons';

export interface OnboardingData {
  firstName: string;
  lastName: string;
  email: string;
  photoUrl: string | null;
}

export interface OnboardingV2Props {
  open: boolean;
  /** O usuário já tem senha definida? (Sem senha, a etapa 2 é obrigatória.) */
  hasPassword: boolean;
  /** Salva o perfil no banco (PATCH /api/profile). Lança erro quando falhar. */
  onSave: (data: OnboardingData) => Promise<void>;
  /** Define a senha do usuário logado (POST /api/auth/set-password). */
  onSetPassword: (password: string) => Promise<void>;
  onToast: (msg: string) => void;
}

export default function OnboardingV2({
  open,
  hasPassword,
  onSave,
  onSetPassword,
  onToast,
}: OnboardingV2Props) {
  const [step, setStep] = useState<1 | 2>(1);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  const onPhotoFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await fileToProfilePhoto(file);
      if (!dataUrl) {
        onToast('Escolha um arquivo de imagem.');
        return;
      }
      setPhotoUrl(dataUrl);
      setPhotoSheet(false);
    } catch {
      onToast('Não foi possível ler essa foto. Tente outra imagem.');
    }
  };

  const profileData = (): OnboardingData => ({
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    email: email.trim(),
    photoUrl,
  });

  const validateProfile = (): string | null => {
    if (!firstName.trim()) return 'Informe seu nome.';
    if (!lastName.trim()) return 'Informe seu sobrenome.';
    if (!isValidEmail(email)) return 'Informe um e-mail válido.';
    return null;
  };

  /** Passo 1 → passo 2 (ou salva direto quando já há senha). */
  const next = async () => {
    const problem = validateProfile();
    if (problem) {
      onToast(problem);
      return;
    }
    if (hasPassword) {
      setSaving(true);
      try {
        await onSave(profileData());
      } catch {
        onToast('Não foi possível salvar o perfil. Tente de novo.');
      } finally {
        setSaving(false);
      }
      return;
    }
    setStep(2);
  };

  /** Passo 2: salva o perfil e define a senha — só então entra. */
  const finish = async () => {
    if (passwordIssues(password).length > 0) {
      onToast(
        `A senha precisa ter: ${passwordIssues(password)
          .map((r) => r.label.toLowerCase())
          .join(', ')}.`,
      );
      return;
    }
    if (password !== passwordConfirm) {
      onToast('As senhas não coincidem.');
      return;
    }
    setSaving(true);
    try {
      await onSave(profileData());
    } catch {
      onToast('Não foi possível salvar o perfil. Tente de novo.');
      setSaving(false);
      return;
    }
    try {
      await onSetPassword(password);
    } catch {
      onToast('Não foi possível definir a senha. Tente de novo.');
      setSaving(false);
      return;
    }
    setSaving(false);
  };

  if (!open) return null;

  const initial = firstName.trim().charAt(0).toUpperCase() || '?';
  const passwordValid =
    password.length > 0 && passwordIssues(password).length === 0 && password === passwordConfirm;

  return (
    <section className="overlay ov-home ov-onboarding open in" aria-label="Configurar perfil">
      <div className="ov-bg" aria-hidden="true" />
      <div className="ov-panel">
        <div className="scroll no-nav">
          <div style={{ textAlign: 'center', paddingTop: 34 }}>
            <h2 style={{ fontSize: 28, fontWeight: 800, letterSpacing: '.01em' }}>
              {step === 1 ? (
                <>
                  Vamos configurar
                  <br />
                  seu perfil
                </>
              ) : (
                <>
                  Escolha
                  <br />
                  sua senha
                </>
              )}
            </h2>
            <p
              style={{
                color: 'var(--ink-72)',
                fontSize: 14.5,
                lineHeight: 1.55,
                marginTop: 8,
                padding: '0 12px',
              }}
            >
              {step === 1
                ? 'Sua foto, seu nome e seu e-mail aparecem no topo do app e são como você entra. Dá para mudar depois, em Perfil · Dados pessoais.'
                : 'É com ela que você entra no app. Guarde bem — não há recuperação de senha dentro do app.'}
            </p>
          </div>

          {step === 1 && (
            <>
              <div style={{ textAlign: 'center', marginTop: 26 }}>
                <div className="profile-photo-wrap">
                  <button
                    type="button"
                    className={`avatar profile-photo-main${photoUrl ? ' has-photo' : ''}`}
                    style={{ fontSize: 38 }}
                    onClick={() => setPhotoSheet(true)}
                    aria-label="Escolher foto do perfil"
                  >
                    {photoUrl ? (
                      <img className="profile-img" src={photoUrl} alt="" />
                    ) : (
                      initial
                    )}
                    {/* Sem bolinha vermelha (pedido do usuário, 2026-12-11). */}
                  </button>
                  <button
                    type="button"
                    className="profile-cam-badge"
                    onClick={() => setPhotoSheet(true)}
                    aria-label="Escolher foto do perfil"
                  >
                    <IconCamera />
                  </button>
                </div>
                <p style={{ color: 'var(--ink-55)', fontSize: 13.5, marginTop: 10 }}>
                  {photoUrl ? 'Toque na foto para trocar' : 'Toque para escolher sua foto (opcional)'}
                </p>
              </div>

              <div className="card" style={{ marginTop: 22 }}>
                <div className="field">
                  <label htmlFor="ob-firstName">Nome</label>
                  <input
                    id="ob-firstName"
                    value={firstName}
                    autoComplete="given-name"
                    placeholder="Seu nome"
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ob-lastName">Sobrenome</label>
                  <input
                    id="ob-lastName"
                    value={lastName}
                    autoComplete="family-name"
                    placeholder="Seu sobrenome"
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
                <div className="field" style={{ marginBottom: 2 }}>
                  <label htmlFor="ob-email">E-mail</label>
                  <input
                    id="ob-email"
                    type="email"
                    value={email}
                    autoComplete="email"
                    placeholder="voce@email.com"
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="button"
                className="cta"
                style={{ marginTop: 16 }}
                onClick={() => void next()}
                disabled={saving}
              >
                {saving ? 'Salvando…' : hasPassword ? 'Salvar e entrar' : 'Continuar'}
              </button>
              <p
                style={{
                  fontSize: 13,
                  color: 'var(--ink-55)',
                  lineHeight: 1.55,
                  marginTop: 12,
                  textAlign: 'center',
                }}
              >
                A foto, o nome e o e-mail ficam salvos na sua conta.
              </p>
            </>
          )}

          {step === 2 && (
            <>
              <div className="card" style={{ marginTop: 26 }}>
                <div className="field">
                  <label htmlFor="ob-password">Senha</label>
                  <input
                    id="ob-password"
                    type="password"
                    value={password}
                    autoComplete="new-password"
                    placeholder="Crie sua senha"
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <PasswordChecklist password={password} />
                <div className="field" style={{ marginTop: 12, marginBottom: 2 }}>
                  <label htmlFor="ob-password-confirm">Confirmar senha</label>
                  <input
                    id="ob-password-confirm"
                    type="password"
                    value={passwordConfirm}
                    autoComplete="new-password"
                    placeholder="Repita a senha"
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                  />
                </div>
                {passwordConfirm.length > 0 && password !== passwordConfirm && (
                  <p style={{ color: '#ff9d9d', fontSize: 13.5, marginTop: 8 }}>
                    As senhas não coincidem.
                  </p>
                )}
              </div>

              <button
                type="button"
                className="cta"
                style={{ marginTop: 16 }}
                onClick={() => void finish()}
                disabled={saving || !passwordValid}
              >
                {saving ? 'Salvando…' : 'Criar senha e entrar'}
              </button>
              <button
                type="button"
                className="cta ghosty"
                style={{ marginTop: 10 }}
                onClick={() => setStep(1)}
              >
                Voltar
              </button>
              <p
                style={{
                  fontSize: 13,
                  color: 'var(--ink-55)',
                  lineHeight: 1.55,
                  marginTop: 12,
                  textAlign: 'center',
                }}
              >
                Sem a senha, não dá para entrar no app.
              </p>
            </>
          )}
        </div>
      </div>

      {/* ── Folha da foto (mesma do Perfil) ── */}
      {photoSheet && <div className="scrim on" onClick={() => setPhotoSheet(false)} aria-hidden />}
      <div
        className={`sheet${photoSheet ? ' on' : ''}`}
        role="dialog"
        aria-label="Foto do perfil"
        aria-hidden={!photoSheet}
      >
        <div className="grab" />
        <h3>Foto do perfil</h3>
        <p className="sub">A foto aparece no perfil e no avatar do topo das telas.</p>
        <button type="button" className="sheet-row" onClick={() => galleryRef.current?.click()}>
          <span className="ic">
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="2.5" />
              <circle cx="9" cy="10" r="1.6" />
              <path d="m5 17.5 4.5-4 3 2.6 2.7-2.3 3.8 3.7" />
            </svg>
          </span>
          <span className="grow">
            <span className="t1">Escolher da galeria</span>
            <br />
            <span className="t2">Usar uma foto que já está no aparelho</span>
          </span>
          <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
        </button>
        <button type="button" className="sheet-row" onClick={() => cameraRef.current?.click()}>
          <span className="ic">
            <IconCamera />
          </span>
          <span className="grow">
            <span className="t1">Tirar foto</span>
            <br />
            <span className="t2">Abrir a câmera agora</span>
          </span>
          <span style={{ color: 'var(--ink-55)', fontSize: 22 }}>›</span>
        </button>
        {photoUrl && (
          <button
            type="button"
            className="sheet-row"
            onClick={() => {
              setPhotoUrl(null);
              setPhotoSheet(false);
            }}
          >
            <span className="ic" style={{ color: '#ff8a80' }}>
              ✕
            </span>
            <span className="grow">
              <span className="t1" style={{ color: '#ff8a80' }}>
                Remover foto
              </span>
              <br />
              <span className="t2">Voltar para a inicial do nome</span>
            </span>
          </button>
        )}
        <button type="button" className="cta ghosty" style={{ marginTop: 10 }} onClick={() => setPhotoSheet(false)}>
          Cancelar
        </button>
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
    </section>
  );
}
