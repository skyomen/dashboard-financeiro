'use client';

/**
 * Perfil da versão 2 — Fase 6 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-profile
 * + subpáginas ov-personal / ov-security / ov-faq / ov-settings):
 * overlay full-screen translúcido sobre a Home (zoom a partir do ícone,
 * X no canto superior esquerdo), foto grande com selo de câmera, cartão
 * do plano, menu Dados pessoais / Segurança / Perguntas frequentes /
 * Configurações e Sair.
 *
 * O que NÃO veio da prévia:
 * - PIN de 4 dígitos / Face ID / bloqueio automático / tela de bloqueio:
 *   não existem no app real. Segurança (rodada 3, entrega 4) mostra o
 *   que existe de verdade: troca de senha, sessões reais por aparelho
 *   (lista + desconectar, com estado honesto enquanto a migração de
 *   sessões não é aplicada) e Excluir conta — este último só a
 *   interface por enquanto: confirmar NÃO apaga nada e a tela diz isso
 *   (decisão pendente do usuário: manter também o "Sair" e se a
 *   exclusão apaga os dados financeiros ou só o login).
 * - "Recomeçar a prévia" e a data de "Último login" da prévia: mock.
 * - "3 de 5 conexões (Nubank, XP e Inter)" do FAQ: mock — virou o número
 *   real de conexões ativas.
 * - "Saldo previsto" no FAQ do Total a pagar: o 3º valor do carrossel
 *   existe desde o item 1 da finalização (saldo em contas − total a pagar).
 *
 * Foto e nome (G7 — persistente no banco desde o item 2 da
 * finalização, redesenhado na Tarefa 2): foto (data URI comprimida no
 * cliente) e nome/sobrenome/e-mail vivem na tabela users e são
 * lidos/salvos por GET + PATCH /api/profile, via o shell. Sem perfil, o
 * estado é vazio honesto.
 */
import { useEffect, useRef, useState } from 'react';
import type { V2Prefs, V2Theme } from '@/lib/v2/prefs';
import { fileToProfilePhoto } from '@/lib/v2/photo';
import {
  IconBell,
  IconBolt,
  IconBrokenHeart,
  IconCamera,
  IconClose,
  IconComputer,
  IconDiamond,
  IconEyeOff,
  IconGear,
  IconHelp,
  IconLock,
  IconLogout,
  IconPerson,
  IconPhone,
  IconShieldCheck,
  IconTablet,
} from './icons';
import { Scrim, Sheet } from './Sheet';
import PasswordChecklist from './PasswordChecklist';
import { SETTLE_LOGO_CREME_SVG } from './logo';
import { passwordIssues } from '@/lib/auth/password-rules';
import {
  changePassword,
  fetchDeviceSessions,
  friendlyError,
  revokeDeviceSession,
  revokeOtherDeviceSessions,
  type DeviceSession,
} from '@/lib/v2/api';

export type ProfileView = 'profile' | 'personal' | 'security' | 'faq' | 'settings';

/** Nome/sobrenome/e-mail exibidos — persistentes no banco (GET + PATCH
 * /api/profile, via o shell). Sem perfil, os campos são ''. */
export interface ProfileData {
  firstName: string;
  lastName: string;
  email: string;
}

export interface ProfileV2Props {
  open: boolean;
  onClose: () => void;
  /** Vista a abrir junto (vinda do Mais: Perfil ou Configurações). */
  initialView: ProfileView | null;
  onInitialViewConsumed: () => void;
  photoUrl: string | null;
  /** Salva a foto no banco (null = remover). Lança erro quando falhar. */
  onPhotoChange: (url: string | null) => Promise<void>;
  profile: ProfileData;
  /** Salva nome/sobrenome/e-mail no banco. Lança erro quando falhar. */
  onProfileChange: (p: ProfileData) => Promise<void>;
  prefs: V2Prefs;
  onPrefsChange: (p: V2Prefs) => void;
  onToast: (msg: string) => void;
}

const THEME_STATUS: Record<V2Theme, string> = {
  suave: 'Tema suave: o degradê padrão das telas.',
  escuro: 'Tema escuro aplicado em todo o app: fundos, painéis e cartões mais fechados, inclusive nesta tela.',
  vibrante:
    'Tema vibrante aplicado em todo o app: cores mais vivas em fundos, painéis e cartões, inclusive nesta tela.',
};

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Como conecto um cartão ou conta?',
    a: 'Em Cartões, toque em “Adicionar cartão”. Você pode cadastrar manualmente (nome, limite, dia de fechamento e vencimento) ou conectar pelo Open Finance: você escolhe o banco, autoriza lá mesmo e os dados chegam sincronizados. Quantas conexões estão em uso aparece na tela de Cartões.',
  },
  {
    q: 'Como os cartões são sincronizados?',
    a: 'Depois que você autoriza no banco, a conexão traz saldo, limite, fatura e lançamentos para o app. Na tela do cartão, o botão Sincronizar busca as novidades na hora; o horário da última sincronização aparece no detalhe de cada cartão.',
  },
  {
    q: 'Como funciona o ciclo de fatura?',
    a: 'Cada cartão tem o seu próprio dia de fechamento e de vencimento, vindos do banco: o que você gasta até o dia do fechamento entra na fatura atual; o que gasta depois vai para a próxima. Por exemplo, num cartão que fecha dia 20 e vence dia 27, compras de 21/dez a 20/jan são a fatura que vence em 27/jan. É esse ciclo, cartão a cartão, que define em qual mês cada compra conta — conectar um cartão novo não muda a conta dos outros.',
  },
  {
    q: 'O que é o “Total despesas” da Home?',
    a: 'É o consumo do mês selecionado, até o momento: de cada cartão, a fatura do ciclo que vence no mês seguinte, só com o que já foi lançado até agora (compras menos estornos, igual ao banco — conforme novas compras entram, o valor muda); mais conta, manuais e contas fixas lançados no mês. Parcelas ainda a lançar não entram aqui: elas aparecem em Parcelas e nas projeções. Ao lado, o carrossel mostra o saldo atual e o saldo previsto (saldo atual + receita fixa/recorrente ainda a receber − total despesas do mês). “Próximos vencimentos” mostra o que vence dentro do mês — a fatura dele é o consumo do mês anterior.',
  },
  {
    q: 'Como funcionam as parcelas?',
    a: 'A página Parcelas reúne os parcelamentos de todos os cartões: quanto está comprometido no mês, o total que ainda resta, quantas compras e parcelas faltam e a projeção mês a mês até a última terminar. Cada parcela cai na fatura do ciclo do seu cartão, e o filtro por cartão fica no menu Filtros da própria página.',
  },
  {
    q: 'O que mostra a projeção de 60 meses?',
    a: 'Em Fluxo de Caixa (e no resumo da Análise), a projeção avança 60 meses somando receita, contas fixas e parcelas já conhecidas, mostrando o saldo previsto mês a mês e alertando quando algum mês fica negativo. A Análise também traz o ritmo de gastos do mês e os maiores gastos, para você ver rápido se está acima ou abaixo do previsto.',
  },
  {
    q: 'Como edito um lançamento?',
    a: 'Em Movimentações, toque na linha do lançamento: o editor abre como um cartão sobre a página, com descrição, valor, data, tipo, categoria e cartão/conta. Ao salvar, a lista se reordena pela data de lançamento e os totais do mês, das categorias e da projeção são recalculados.',
  },
  {
    q: 'Como filtro e busco lançamentos?',
    a: 'Em Movimentações, o botão Filtros reúne tudo em um menu só: cartão ou conta, busca por descrição, período, tipo (entradas ou saídas) e categoria. A lupa no topo das telas também pesquisa lançamentos, cartões e valores no mês selecionado.',
  },
  {
    q: 'Como defino metas por categoria?',
    a: 'As metas por categoria são editadas na tela Gastos por categoria (botão Detalhes na seção Gastos por categoria da Home, ou "Ver categorias e metas" na Análise): toque em "Definir meta" ou "Editar meta" numa categoria e salve o teto mensal. A soma das metas é o total previsto usado no Ritmo de gastos da Análise.',
  },
  {
    q: 'Como o app é protegido?',
    a: 'Cada pessoa entra com o próprio nome completo ou e-mail e a senha que definiu no primeiro acesso. Em Perfil → Segurança você troca a senha e vê em quais aparelhos a conta está aberta, podendo desconectar os outros. A senha do seu banco nunca passa pelo Settle: você autoriza a conexão pelo Open Finance, direto no banco, e o app recebe só os dados sincronizados.',
  },
];

function initialOf(firstName: string): string {
  const c = firstName.trim().charAt(0);
  return c ? c.toUpperCase() : '?';
}

/** Nome completo para exibição (nome + sobrenome). */
function displayName(p: ProfileData): string {
  return `${p.firstName} ${p.lastName}`.trim();
}

/** Rodapé de marca (entrega 4): logo pequena + versão + slogan. */
function SettleFooter() {
  return (
    <div className="settle-footer">
      <span
        className="settle-footer-logo"
        role="img"
        aria-label="Settle"
        dangerouslySetInnerHTML={{ __html: SETTLE_LOGO_CREME_SVG }}
      />
      <p className="settle-footer-version">Settle · version 1.0.0.2</p>
      <p className="settle-footer-slogan">Suas contas, resolvidas.</p>
    </div>
  );
}

/** Ícone pelo rótulo do aparelho ("iPhone · Safari" etc.). */
function DeviceIcon({ label }: { label: string }) {
  if (/iPad|Tablet/.test(label)) return <IconTablet />;
  if (/iPhone|iPod|Celular/.test(label)) return <IconPhone />;
  return <IconComputer />;
}

/** "agora há pouco" / "hoje às 14:32" / "ontem às …" / "10/12 às …". */
function formatLastSeen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (Date.now() - d.getTime() < 5 * 60 * 1000) return 'agora há pouco';
  if (sameDay) return `hoje às ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `ontem às ${time}`;
  const day = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${day} às ${time}`;
}

export default function ProfileV2(props: ProfileV2Props) {
  const {
    open,
    onClose,
    initialView,
    onInitialViewConsumed,
    photoUrl,
    onPhotoChange,
    profile,
    onProfileChange,
    prefs,
    onPrefsChange,
    onToast,
  } = props;

  /* ── Overlay: montagem + zoom de entrada / reverso ao fechar ── */
  const [visible, setVisible] = useState(false);
  const [animIn, setAnimIn] = useState(false);
  useEffect(() => {
    if (open) {
      setVisible(true);
      const t = window.setTimeout(() => setAnimIn(true), 40);
      return () => window.clearTimeout(t);
    }
    if (!visible) return;
    setAnimIn(false);
    const t = window.setTimeout(() => setVisible(false), 340);
    return () => window.clearTimeout(t);
  }, [open, visible]);

  /* ── Vista interna (perfil ou subpágina) ── */
  const [view, setView] = useState<ProfileView>('profile');
  useEffect(() => {
    if (open && initialView) {
      setView(initialView);
      onInitialViewConsumed();
    }
  }, [open, initialView, onInitialViewConsumed]);
  useEffect(() => {
    if (!open) setView('profile');
  }, [open ]);

  /* ── FAQ: item aberto ── */
  const [faqOpen, setFaqOpen] = useState<number | null>(null);

  /* ── Dados pessoais: rascunho do formulário ── */
  const [draft, setDraft] = useState<ProfileData>(profile);
  useEffect(() => {
    if (view === 'personal') setDraft(profile);
  }, [view, profile]);

  /* ── Foto: folha galeria/câmera/remover + inputs nativos ── */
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
      await onPhotoChange(dataUrl);
      setPhotoSheet(false);
      onToast('Foto atualizada.');
    } catch {
      onToast('Não foi possível salvar a foto. Tente de novo.');
    }
  };

  /* ── Segurança (entrega 4): troca de senha, sessões, excluir conta ── */
  const [pwSheet, setPwSheet] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const openPwSheet = () => {
    setPwCurrent('');
    setPwNew('');
    setPwConfirm('');
    setPwError(null);
    setPwSheet(true);
  };

  const submitChangePassword = async () => {
    if (!pwCurrent) {
      setPwError('Informe a senha atual.');
      return;
    }
    if (passwordIssues(pwNew).length > 0) {
      setPwError('A nova senha ainda não cumpre todas as regras abaixo.');
      return;
    }
    if (pwNew !== pwConfirm) {
      setPwError('As senhas não coincidem.');
      return;
    }
    if (pwNew === pwCurrent) {
      setPwError('A nova senha precisa ser diferente da senha atual.');
      return;
    }
    setPwSaving(true);
    setPwError(null);
    try {
      const { sessionsEnabled } = await changePassword({
        currentPassword: pwCurrent,
        newPassword: pwNew,
        newPasswordConfirm: pwConfirm,
      });
      setPwSheet(false);
      onToast(
        sessionsEnabled
          ? 'Senha alterada. Os outros aparelhos foram desconectados.'
          : 'Senha alterada.',
      );
      void loadSessions();
    } catch (err) {
      setPwError(friendlyError(err, 'Não foi possível trocar a senha. Tente de novo.'));
    } finally {
      setPwSaving(false);
    }
  };

  type SessionsState =
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'ready'; enabled: boolean; sessions: DeviceSession[] };
  const [sessionsState, setSessionsState] = useState<SessionsState>({ status: 'loading' });
  const [disconnectTarget, setDisconnectTarget] = useState<DeviceSession | 'others' | null>(
    null,
  );
  const [disconnecting, setDisconnecting] = useState(false);

  const loadSessions = async () => {
    setSessionsState({ status: 'loading' });
    try {
      const data = await fetchDeviceSessions();
      setSessionsState({ status: 'ready', enabled: data.enabled, sessions: data.sessions });
    } catch {
      setSessionsState({ status: 'error' });
    }
  };

  // Lista real ao abrir a Segurança (sem polling; recarrega ao voltar).
  useEffect(() => {
    if (open && view === 'security') void loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, view]);

  const confirmDisconnect = async () => {
    if (!disconnectTarget) return;
    setDisconnecting(true);
    try {
      if (disconnectTarget === 'others') {
        await revokeOtherDeviceSessions();
        onToast('Outros aparelhos desconectados.');
      } else {
        await revokeDeviceSession(disconnectTarget.id);
        onToast(`${disconnectTarget.deviceLabel} desconectado.`);
      }
      setDisconnectTarget(null);
      void loadSessions();
    } catch (err) {
      onToast(friendlyError(err, 'Não foi possível desconectar. Tente de novo.'));
    } finally {
      setDisconnecting(false);
    }
  };

  /* Excluir conta — SÓ interface nesta versão (entrega 4). Nenhuma
     chamada de exclusão é feita: ao confirmar, a tela diz com todas as
     letras que a exclusão ainda não foi ativada e nada foi apagado.
     PONTO DE LIGAÇÃO FUTURO: quando a exclusão real existir, é aqui
     (confirmDeleteAccount) que entra a chamada ao servidor — depois
     da decisão do usuário sobre manter também o "Sair" e sobre apagar
     os dados financeiros ou só o login. Não fingir sucesso antes. */
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2 | 3>(0);
  const [deleteWord, setDeleteWord] = useState('');
  const confirmDeleteAccount = () => {
    // Sem exclusão real nesta versão: só avança para a mensagem honesta.
    setDeleteStep(3);
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      /* Mesmo sem resposta, a sessão local acaba: volta para o login. */
    }
    window.location.href = '/login';
  };

  if (!visible) return null;

  const setPref = <K extends keyof V2Prefs>(key: K, value: V2Prefs[K]) => {
    onPrefsChange({ ...prefs, [key]: value });
  };

  const sub = (key: keyof V2Prefs, on: string, off: string) =>
    prefs[key] ? on : off;

  const topTitle: Record<ProfileView, string | null> = {
    profile: null,
    personal: 'Dados pessoais',
    security: 'Segurança',
    faq: 'Perguntas frequentes',
    settings: 'Configurações',
  };

  return (
    <section
      className={`overlay ov-home ov-profile open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`}
      aria-label="Perfil"
      aria-hidden={!open}
    >
      <div className="ov-bg" aria-hidden="true" />
      <div className="ov-panel">
        <div className="topbar">
          {view === 'profile' ? (
            <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar perfil">
              <IconClose />
            </button>
          ) : (
            <>
              <button
                type="button"
                className="close-btn"
                onClick={() => setView('profile')}
                aria-label="Voltar ao perfil"
              >
                ‹
              </button>
              <p style={{ fontWeight: 700, fontSize: 16 }}>{topTitle[view]}</p>
            </>
          )}
        </div>

        <div className="scroll no-nav">
          {view === 'profile' && (
            <>
              <div style={{ textAlign: 'center', paddingTop: 8 }}>
                <div className="profile-photo-wrap">
                  <button
                    type="button"
                    className={`avatar profile-photo-main${photoUrl ? ' has-photo' : ''}`}
                    style={{ fontSize: 38 }}
                    onClick={() => setPhotoSheet(true)}
                    aria-label="Trocar foto do perfil"
                  >
                    {photoUrl ? (
                      <img className="profile-img" src={photoUrl} alt="" />
                    ) : (
                      initialOf(profile.firstName)
                    )}
                    {/* Sem bolinha vermelha: removida a pedido do usuário
                        (2026-12-11, resolve o item A1 da auditoria). Não repor. */}
                  </button>
                  <button
                    type="button"
                    className="profile-cam-badge"
                    onClick={() => setPhotoSheet(true)}
                    aria-label="Trocar foto do perfil"
                  >
                    <IconCamera />
                  </button>
                </div>
                <h2 style={{ fontSize: 29, fontWeight: 800, letterSpacing: '.01em', marginTop: 16 }}>
                  {displayName(profile).toUpperCase() || 'SEU NOME'}
                </h2>
                <p style={{ color: 'var(--ink-55)', fontSize: 15, marginTop: 3 }}>
                  {profile.email || 'Complete seu perfil em Dados pessoais'}
                </p>
              </div>

              <div className="card plan-premium" style={{ marginTop: 22 }}>
                <span className="plan-line">
                  <span className="plan-ic">
                    <IconDiamond />
                  </span>
                  <span className="plan-name">Super Premium</span>
                </span>
              </div>

              <div className="menu-card" style={{ marginTop: 14 }}>
                <button type="button" className="menu-row" onClick={() => setView('personal')}>
                  <span className="ic">
                    <IconPerson />
                  </span>
                  <span className="grow">
                    <span className="t1">Dados pessoais</span>
                  </span>
                  <span className="chev">›</span>
                </button>
                <button type="button" className="menu-row" onClick={() => setView('security')}>
                  <span className="ic">
                    <IconShieldCheck />
                  </span>
                  <span className="grow">
                    <span className="t1">Segurança</span>
                    <span className="t2">Senha de acesso e sessão</span>
                  </span>
                  <span className="chev">›</span>
                </button>
                <button type="button" className="menu-row" onClick={() => setView('faq')}>
                  <span className="ic">
                    <IconHelp />
                  </span>
                  <span className="grow">
                    <span className="t1">Perguntas frequentes</span>
                  </span>
                  <span className="chev">›</span>
                </button>
                <button type="button" className="menu-row" onClick={() => setView('settings')}>
                  <span className="ic">
                    <IconGear />
                  </span>
                  <span className="grow">
                    <span className="t1">Configurações</span>
                  </span>
                  <span className="chev">›</span>
                </button>
              </div>

              <div className="menu-card" style={{ marginTop: 14 }}>
                <button type="button" className="menu-row" onClick={logout}>
                  <span className="ic">
                    <IconLogout />
                  </span>
                  <span className="grow">
                    <span className="t1">Sair</span>
                  </span>
                </button>
              </div>

              <SettleFooter />
            </>
          )}

          {view === 'personal' && (
            <>
              <div style={{ textAlign: 'center', paddingTop: 6 }}>
                <div className="pp-photo-wrap">
                  <button
                    type="button"
                    className={`avatar profile-photo-main${photoUrl ? ' has-photo' : ''}`}
                    style={{ fontSize: 32 }}
                    onClick={() => setPhotoSheet(true)}
                    aria-label="Trocar foto do perfil"
                  >
                    {photoUrl ? (
                      <img className="profile-img" src={photoUrl} alt="" />
                    ) : (
                      initialOf(draft.firstName)
                    )}
                  </button>
                  <button
                    type="button"
                    className="profile-cam-badge"
                    onClick={() => setPhotoSheet(true)}
                    aria-label="Trocar foto do perfil"
                  >
                    <IconCamera />
                  </button>
                </div>
                <h2 style={{ fontSize: 24, fontWeight: 800, marginTop: 13 }}>
                  {(displayName(draft) || 'SEU NOME').toUpperCase()}
                </h2>
                <p style={{ color: 'var(--ink-55)', fontSize: 14.5, marginTop: 2 }}>
                  {draft.email}
                </p>
              </div>

              <div className="card" style={{ marginTop: 20 }}>
                <div className="field">
                  <label htmlFor="pp-firstName">Nome</label>
                  <input
                    id="pp-firstName"
                    value={draft.firstName}
                    autoComplete="given-name"
                    onChange={(e) => setDraft({ ...draft, firstName: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="pp-lastName">Sobrenome</label>
                  <input
                    id="pp-lastName"
                    value={draft.lastName}
                    autoComplete="family-name"
                    onChange={(e) => setDraft({ ...draft, lastName: e.target.value })}
                  />
                </div>
                <div className="field" style={{ marginBottom: 2 }}>
                  <label htmlFor="pp-email">E-mail</label>
                  <input
                    id="pp-email"
                    type="email"
                    value={draft.email}
                    autoComplete="email"
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  />
                </div>
              </div>

              <button
                type="button"
                className="cta"
                style={{ marginTop: 16 }}
                onClick={async () => {
                  const firstName = draft.firstName.trim();
                  const lastName = draft.lastName.trim();
                  const email = draft.email.trim();
                  if (!firstName) {
                    onToast('Informe seu nome.');
                    return;
                  }
                  if (!lastName) {
                    onToast('Informe seu sobrenome.');
                    return;
                  }
                  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    onToast('Informe um e-mail válido.');
                    return;
                  }
                  try {
                    await onProfileChange({ firstName, lastName, email });
                    onToast('Dados salvos.');
                    setView('profile');
                  } catch {
                    onToast('Não foi possível salvar os dados. Tente de novo.');
                  }
                }}
              >
                Salvar alterações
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
                Ao salvar, o nome e o e-mail mudam na hora no cabeçalho do Perfil. O nome
                completo e o e-mail são como você entra no app.
              </p>
            </>
          )}

          {view === 'security' && (
            <>
              <h2 className="screen-title" style={{ fontSize: 30 }}>
                Acesso e proteção
              </h2>
              <p style={{ color: 'var(--ink-72)', fontSize: 14.5, lineHeight: 1.5, marginTop: 2 }}>
                Sua senha, os aparelhos onde a conta está aberta e a exclusão da conta.
              </p>

              <div className="menu-card" style={{ marginTop: 16 }}>
                <button type="button" className="menu-row" onClick={openPwSheet}>
                  <span className="ic">
                    <IconLock />
                  </span>
                  <span className="grow">
                    <span className="t1">Senha de acesso</span>
                    <span className="t2">
                      Toque para trocar. Ao trocar, os outros aparelhos são desconectados
                    </span>
                  </span>
                  <span className="chev">›</span>
                </button>
              </div>

              <p className="kicker" style={{ margin: '22px 2px 10px' }}>
                APARELHOS CONECTADOS
              </p>
              <div className="menu-card">
                {sessionsState.status === 'loading' && (
                  <div className="menu-row">
                    <span className="grow">
                      <span className="t2">Carregando os aparelhos…</span>
                    </span>
                  </div>
                )}
                {sessionsState.status === 'error' && (
                  <div className="menu-row">
                    <span className="grow">
                      <span className="t1">Não foi possível carregar os aparelhos</span>
                      <span className="t2">Verifique sua conexão e tente de novo.</span>
                    </span>
                    <button
                      type="button"
                      className="disconnect-btn"
                      onClick={() => void loadSessions()}
                    >
                      Tentar de novo
                    </button>
                  </div>
                )}
                {sessionsState.status === 'ready' && !sessionsState.enabled && (
                  <div className="menu-row">
                    <span className="ic">
                      <IconShieldCheck />
                    </span>
                    <span className="grow">
                      <span className="t1">Registro por aparelho a caminho</span>
                      <span className="t2">
                        A lista de aparelhos e o desconectar outros ainda serão ativados.
                        Por enquanto, sua sessão vale até você sair neste aparelho.
                      </span>
                    </span>
                  </div>
                )}
                {sessionsState.status === 'ready' &&
                  sessionsState.enabled &&
                  sessionsState.sessions.length === 0 && (
                    <div className="menu-row">
                      <span className="grow">
                        <span className="t2">Nenhum aparelho conectado agora.</span>
                      </span>
                    </div>
                  )}
                {sessionsState.status === 'ready' &&
                  sessionsState.enabled &&
                  sessionsState.sessions.map((session) => (
                    <div className="menu-row" key={session.id}>
                      <span className="ic">
                        <DeviceIcon label={session.deviceLabel} />
                      </span>
                      <span className="grow">
                        <span className="t1">{session.deviceLabel}</span>
                        <span className="t2">
                          {session.current ? (
                            <span className="session-current">Este aparelho</span>
                          ) : (
                            <>Último acesso {formatLastSeen(session.lastSeenAt)}</>
                          )}
                        </span>
                      </span>
                      {!session.current && (
                        <button
                          type="button"
                          className="disconnect-btn"
                          onClick={() => setDisconnectTarget(session)}
                        >
                          Desconectar
                        </button>
                      )}
                    </div>
                  ))}
              </div>
              {sessionsState.status === 'ready' &&
                sessionsState.enabled &&
                sessionsState.sessions.some((session) => !session.current) && (
                  <button
                    type="button"
                    className="cta ghosty"
                    style={{ marginTop: 12 }}
                    onClick={() => setDisconnectTarget('others')}
                  >
                    Desconectar outros aparelhos
                  </button>
                )}

              <div className="menu-card danger" style={{ marginTop: 22 }}>
                <button
                  type="button"
                  className="menu-row"
                  onClick={() => {
                    setDeleteWord('');
                    setDeleteStep(1);
                  }}
                >
                  <span className="ic">
                    <IconBrokenHeart />
                  </span>
                  <span className="grow">
                    <span className="t1">Excluir conta</span>
                    <span className="t2">Apagar sua conta do Settle</span>
                  </span>
                  <span className="chev">›</span>
                </button>
              </div>

              <div className="card" style={{ marginTop: 14 }}>
                <p style={{ fontWeight: 700, fontSize: 15.5 }}>
                  A senha do seu banco nunca passa pelo Settle
                </p>
                <p style={{ fontSize: 13.5, color: 'var(--ink-72)', lineHeight: 1.55, marginTop: 5 }}>
                  Quando você conecta um banco, a autorização acontece no Open Finance,
                  direto com o banco — é você quem libera o acesso por lá. O Settle recebe
                  só os dados sincronizados (saldos, faturas e lançamentos). Sua senha do
                  banco não é pedida, não passa por aqui e não fica guardada no app.
                </p>
              </div>

              <SettleFooter />
            </>
          )}

          {view === 'faq' && (
            <>
              <h2 className="screen-title" style={{ fontSize: 30 }}>
                Como o app funciona
              </h2>
              <p style={{ color: 'var(--ink-72)', fontSize: 14.5, lineHeight: 1.5, marginTop: 2 }}>
                Toque em uma pergunta para ver a resposta.
              </p>
              <div
                className="menu-card"
                style={{ marginTop: 16, paddingTop: 2, paddingBottom: 2 }}
              >
                {FAQ.map((item, i) => (
                  <div className={`faq-item${faqOpen === i ? ' open' : ''}`} key={item.q}>
                    <button
                      type="button"
                      className="faq-q"
                      aria-expanded={faqOpen === i}
                      onClick={() => setFaqOpen(faqOpen === i ? null : i)}
                    >
                      {item.q}
                      <span className="chev">
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="m6 9.5 6 6 6-6" />
                        </svg>
                      </span>
                    </button>
                    <div className="faq-a">{item.a}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {view === 'settings' && (
            <>
              <h2 className="screen-title" style={{ fontSize: 30 }}>
                Configurações
              </h2>
              <p style={{ color: 'var(--ink-72)', fontSize: 14.5, lineHeight: 1.5, marginTop: 2 }}>
                Tudo aqui vale na hora, sem precisar salvar.
              </p>

              <p className="kicker" style={{ margin: '20px 2px 10px' }}>
                NOTIFICAÇÕES
              </p>
              <div className="menu-card">
                <div className="menu-row">
                  <span className="ic">
                    <IconBell />
                  </span>
                  <span className="grow">
                    <span className="t1">Vencimentos</span>
                    <span className="t2">
                      {sub('notifDue', 'Ativadas · faturas e contas fixas', 'Desativadas')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-checked={prefs.notifDue}
                    aria-label="Notificações de vencimentos"
                    onClick={() => setPref('notifDue', !prefs.notifDue)}
                  />
                </div>
                <div className="menu-row">
                  <span className="ic">
                    <IconBell />
                  </span>
                  <span className="grow">
                    <span className="t1">Fatura fechada</span>
                    <span className="t2">
                      {sub('notifInvoice', 'Ativadas · ao fechar cada ciclo', 'Desativadas')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-checked={prefs.notifInvoice}
                    aria-label="Notificações de fatura fechada"
                    onClick={() => setPref('notifInvoice', !prefs.notifInvoice)}
                  />
                </div>
                <div className="menu-row">
                  <span className="ic">
                    <IconBell />
                  </span>
                  <span className="grow">
                    <span className="t1">Alertas da projeção</span>
                    <span className="t2">{sub('notifProj', 'Ativados', 'Desativados')}</span>
                  </span>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-checked={prefs.notifProj}
                    aria-label="Alertas da projeção"
                    onClick={() => setPref('notifProj', !prefs.notifProj)}
                  />
                </div>
              </div>
              <p style={{ fontSize: 13, color: 'var(--ink-55)', lineHeight: 1.5, marginTop: 9 }}>
                As notificações ainda não são enviadas pelo app — a preferência fica salva para
                quando o envio existir.
              </p>

              <p className="kicker" style={{ margin: '22px 2px 10px' }}>
                APARÊNCIA
              </p>
              <div className="seg" style={{ marginBottom: 0 }}>
                {(
                  [
                    ['suave', 'Suave', 'linear-gradient(180deg,#25889f,#0a3847)'],
                    ['escuro', 'Escuro', 'linear-gradient(180deg,#123c47,#030c10)'],
                    ['vibrante', 'Vibrante', 'linear-gradient(180deg,#31a3c2,#0d4a61)'],
                  ] as [V2Theme, string, string][]
                ).map(([value, label, dot]) => (
                  <button
                    key={value}
                    type="button"
                    className={prefs.theme === value ? 'on' : ''}
                    onClick={() => setPref('theme', value)}
                  >
                    <span className="theme-dot" style={{ background: dot }} />
                    {label}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 13, color: 'var(--ink-55)', lineHeight: 1.5, marginTop: 9 }}>
                {THEME_STATUS[prefs.theme]}
              </p>

              <p className="kicker" style={{ margin: '22px 2px 10px' }}>
                PRIVACIDADE E MOVIMENTO
              </p>
              <div className="menu-card">
                <div className="menu-row">
                  <span className="ic">
                    <IconEyeOff />
                  </span>
                  <span className="grow">
                    <span className="t1">Ocultar valores</span>
                    <span className="t2">
                      {sub('hideValues', 'Ativado · valores desfocados', 'Desativado · valores visíveis')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-checked={prefs.hideValues}
                    aria-label="Ocultar valores"
                    onClick={() => setPref('hideValues', !prefs.hideValues)}
                  />
                </div>
                <div className="menu-row">
                  <span className="ic">
                    <IconBolt />
                  </span>
                  <span className="grow">
                    <span className="t1">Reduzir animações</span>
                    <span className="t2">
                      {sub('reduceMotion', 'Ativado · animações reduzidas', 'Desativado · transições completas')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-checked={prefs.reduceMotion}
                    aria-label="Reduzir animações"
                    onClick={() => setPref('reduceMotion', !prefs.reduceMotion)}
                  />
                </div>
              </div>

              <SettleFooter />
            </>
          )}
        </div>
      </div>

      {/* ── Folha: trocar senha (Segurança, entrega 4) ── */}
      <Scrim open={pwSheet} onClick={() => setPwSheet(false)} />
      <Sheet open={pwSheet} keepMounted ariaLabel="Trocar senha de acesso">
        <div className="grab" />
        <h3>Trocar senha de acesso</h3>
        <p className="sub">
          Informe a senha atual e escolha a nova. Ao trocar, os outros aparelhos são
          desconectados e precisam entrar de novo.
        </p>
        <div className="field">
          <label htmlFor="pw-current">Senha atual</label>
          <input
            id="pw-current"
            type="password"
            autoComplete="current-password"
            value={pwCurrent}
            onChange={(e) => setPwCurrent(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="pw-new">Nova senha</label>
          <input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            value={pwNew}
            onChange={(e) => setPwNew(e.target.value)}
          />
          <PasswordChecklist password={pwNew} />
        </div>
        <div className="field">
          <label htmlFor="pw-confirm">Confirmar nova senha</label>
          <input
            id="pw-confirm"
            type="password"
            autoComplete="new-password"
            value={pwConfirm}
            onChange={(e) => setPwConfirm(e.target.value)}
          />
        </div>
        {pwError && (
          <p role="alert" style={{ color: '#ffab9e', fontSize: 14, lineHeight: 1.5, marginTop: 4 }}>
            {pwError}
          </p>
        )}
        <button
          type="button"
          className="cta"
          style={{ marginTop: 14 }}
          disabled={pwSaving}
          onClick={() => void submitChangePassword()}
        >
          {pwSaving ? 'Trocando…' : 'Trocar senha'}
        </button>
        <button
          type="button"
          className="cta ghosty"
          style={{ marginTop: 10 }}
          onClick={() => setPwSheet(false)}
        >
          Cancelar
        </button>
      </Sheet>

      {/* ── Folha: confirmar desconectar aparelho(s) ── */}
      <Scrim open={disconnectTarget !== null} onClick={() => setDisconnectTarget(null)} />
      <Sheet open={disconnectTarget !== null} keepMounted ariaLabel="Desconectar aparelho">
        <div className="grab" />
        <h3>
          {disconnectTarget === 'others'
            ? 'Desconectar outros aparelhos?'
            : 'Desconectar este aparelho?'}
        </h3>
        <p className="sub">
          {disconnectTarget === 'others'
            ? 'Todos os outros aparelhos onde sua conta está aberta serão desconectados e vão precisar entrar de novo com nome ou e-mail e senha. Este aparelho continua conectado.'
            : disconnectTarget
              ? `${disconnectTarget.deviceLabel} será desconectado e vai precisar entrar de novo com nome ou e-mail e senha.`
              : ''}
        </p>
        <button
          type="button"
          className="cta danger"
          style={{ marginTop: 14 }}
          disabled={disconnecting}
          onClick={() => void confirmDisconnect()}
        >
          {disconnecting ? 'Desconectando…' : 'Desconectar'}
        </button>
        <button
          type="button"
          className="cta ghosty"
          style={{ marginTop: 10 }}
          onClick={() => setDisconnectTarget(null)}
        >
          Cancelar
        </button>
      </Sheet>

      {/* ── Folha: excluir conta (só interface nesta versão) ── */}
      <Scrim open={deleteStep !== 0} onClick={() => setDeleteStep(0)} />
      <Sheet open={deleteStep !== 0} keepMounted ariaLabel="Excluir conta">
        <div className="grab" />
        {deleteStep === 1 && (
          <>
            <h3>Excluir sua conta?</h3>
            <p className="sub">
              Tem certeza? Excluir a conta é uma decisão séria: você perderia o acesso ao
              Settle neste e nos outros aparelhos.
            </p>
            <p className="sub" style={{ marginTop: 8 }}>
              Se a ideia é só sair neste aparelho, use “Sair” na tela do Perfil — sua conta
              e seus dados continuam guardados para quando você voltar.
            </p>
            <button
              type="button"
              className="cta danger"
              style={{ marginTop: 14 }}
              onClick={() => setDeleteStep(2)}
            >
              Quero excluir mesmo assim
            </button>
            <button
              type="button"
              className="cta ghosty"
              style={{ marginTop: 10 }}
              onClick={() => setDeleteStep(0)}
            >
              Manter minha conta
            </button>
          </>
        )}
        {deleteStep === 2 && (
          <>
            <h3>Confirme para excluir</h3>
            <p className="sub">
              Para confirmar que é isso mesmo que você quer, digite{' '}
              <strong>EXCLUIR</strong> no campo abaixo.
            </p>
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="delete-word">Digite EXCLUIR</label>
              <input
                id="delete-word"
                autoComplete="off"
                autoCapitalize="characters"
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
                placeholder="EXCLUIR"
              />
            </div>
            <button
              type="button"
              className="cta danger"
              style={{ marginTop: 14 }}
              disabled={deleteWord.trim().toUpperCase() !== 'EXCLUIR'}
              onClick={confirmDeleteAccount}
            >
              Excluir conta
            </button>
            <button
              type="button"
              className="cta ghosty"
              style={{ marginTop: 10 }}
              onClick={() => setDeleteStep(0)}
            >
              Cancelar
            </button>
          </>
        )}
        {deleteStep === 3 && (
          <>
            <h3>A exclusão ainda não foi ativada</h3>
            <p className="sub">
              Nesta versão do Settle, excluir a conta pelo app ainda não está disponível —
              então <strong>nada foi apagado</strong>: sua conta, seus dados e seu acesso
              continuam exatamente como estavam.
            </p>
            <p className="sub" style={{ marginTop: 8 }}>
              Quando a exclusão for ativada, você vai poder concluir por aqui, neste mesmo
              caminho.
            </p>
            <button
              type="button"
              className="cta"
              style={{ marginTop: 14 }}
              onClick={() => setDeleteStep(0)}
            >
              Entendi
            </button>
          </>
        )}
      </Sheet>

      {/* ── Folha da foto ── */}
      <Scrim open={photoSheet} onClick={() => setPhotoSheet(false)} />
      <Sheet open={photoSheet} keepMounted ariaLabel="Foto do perfil">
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
            onClick={async () => {
              try {
                await onPhotoChange(null);
                setPhotoSheet(false);
                onToast('Foto removida.');
              } catch {
                onToast('Não foi possível remover a foto. Tente de novo.');
              }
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
      </Sheet>
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          onPhotoFile(e.target.files?.[0]);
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
          onPhotoFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </section>
  );
}
