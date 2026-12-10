'use client';

/**
 * Onboarding do primeiro acesso (item 2 da rodada de finalização).
 *
 * Depois do login e antes da Home: um mini cadastro com a foto e os
 * mesmos campos da tela de Dados pessoais (nome de exibição, nome de
 * usuário, empresa). Nada aqui é inventado — são os campos que já
 * existiam no Perfil. O onboarding falso da prévia (PIN de 4 dígitos +
 * Face ID simulado) NÃO foi portado: o acesso continua sendo a senha do
 * login; isto aqui é só o cadastro do perfil.
 *
 * A foto usa os mesmos inputs nativos (galeria/câmera) do Perfil e é
 * comprimida no cliente (src/lib/v2/photo.ts) antes de ir para o banco
 * como data URI (users.photoUrl). O componente só some quando o perfil
 * fica completo (nome + foto); o shell decide quando mostrá-lo.
 */
import { useRef, useState } from 'react';
import { fileToProfilePhoto } from '@/lib/v2/photo';
import { IconCamera } from './icons';

export interface OnboardingData {
  displayName: string;
  username: string | null;
  company: string | null;
  photoUrl: string;
}

export interface OnboardingV2Props {
  open: boolean;
  /** Salva no banco (PATCH /api/profile). Lança erro quando falhar. */
  onSave: (data: OnboardingData) => Promise<void>;
  onToast: (msg: string) => void;
}

export default function OnboardingV2({ open, onSave, onToast }: OnboardingV2Props) {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [company, setCompany] = useState('');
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

  const save = async () => {
    const displayName = name.trim();
    if (!displayName) {
      onToast('Informe seu nome para continuar.');
      return;
    }
    if (!photoUrl) {
      onToast('Escolha uma foto para continuar.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        displayName,
        username: username.trim() ? username.trim().replace(/\s/g, '') : null,
        company: company.trim() || null,
        photoUrl,
      });
    } catch {
      onToast('Não foi possível salvar o perfil. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <section className="overlay ov-home ov-onboarding open in" aria-label="Configurar perfil">
      <div className="ov-bg" aria-hidden="true" />
      <div className="ov-panel">
        <div className="scroll no-nav">
          <div style={{ textAlign: 'center', paddingTop: 34 }}>
            <h2 style={{ fontSize: 28, fontWeight: 800, letterSpacing: '.01em' }}>
              Vamos configurar
              <br />
              seu perfil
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
              Sua foto e seu nome aparecem no topo do app. Dá para mudar
              depois, em Perfil · Dados pessoais.
            </p>
          </div>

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
                <span className="dot" />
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
              {photoUrl ? 'Toque na foto para trocar' : 'Toque para escolher sua foto'}
            </p>
          </div>

          <div className="card" style={{ marginTop: 22 }}>
            <div className="field">
              <label htmlFor="ob-name">Nome de exibição</label>
              <input
                id="ob-name"
                value={name}
                autoComplete="name"
                placeholder="Seu nome"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ob-user">Nome de usuário</label>
              <input
                id="ob-user"
                value={username}
                autoComplete="username"
                placeholder="sem espaços"
                onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))}
              />
            </div>
            <div className="field" style={{ marginBottom: 2 }}>
              <label htmlFor="ob-company">Empresa</label>
              <input
                id="ob-company"
                value={company}
                placeholder="Onde você trabalha"
                onChange={(e) => setCompany(e.target.value)}
              />
            </div>
          </div>

          <button
            type="button"
            className="cta"
            style={{ marginTop: 16 }}
            onClick={save}
            disabled={saving}
          >
            {saving ? 'Salvando…' : 'Salvar e entrar'}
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
            A foto e o nome ficam salvos na sua conta.
          </p>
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
