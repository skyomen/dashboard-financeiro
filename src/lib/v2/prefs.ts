/**
 * Preferências de exibição da versão 2 — Fase 6 do porto.
 *
 * Só prefs de exibição vivem aqui (G8 do plano): tema do degradê,
 * ocultar valores, reduzir animações e os interruptores de notificação.
 * Guardadas em localStorage (`df-v2-prefs`) — aceitável SÓ para prefs de
 * exibição, nunca para dados do usuário. Nenhuma pref cria dado no
 * banco e nenhuma notificação é enviada pelo backend hoje (ver o
 * rodapé da tela de Configurações): os interruptores de notificação
 * guardam a preferência para quando o envio existir.
 */
export type V2Theme = 'suave' | 'escuro' | 'vibrante';

export interface V2Prefs {
  /** Degradê do app: suave (padrão da prévia), escuro ou vibrante. */
  theme: V2Theme;
  /** Desfoca os valores em dinheiro nas telas (classe `values-hidden`). */
  hideValues: boolean;
  /** Encurta/para animações e transições (classe `reduce-motion`). */
  reduceMotion: boolean;
  /** Preferência: avisar vencimentos de faturas e contas fixas. */
  notifDue: boolean;
  /** Preferência: avisar quando uma fatura fechar. */
  notifInvoice: boolean;
  /** Preferência: avisar alertas da projeção. */
  notifProj: boolean;
}

export const DEFAULT_PREFS: V2Prefs = {
  theme: 'suave',
  hideValues: false,
  reduceMotion: false,
  notifDue: true,
  notifInvoice: true,
  notifProj: false,
};

const KEY = 'df-v2-prefs';

function isTheme(v: unknown): v is V2Theme {
  return v === 'suave' || v === 'escuro' || v === 'vibrante';
}

export function loadPrefs(): V2Prefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PREFS;
    const p = parsed as Partial<V2Prefs>;
    return {
      theme: isTheme(p.theme) ? p.theme : DEFAULT_PREFS.theme,
      hideValues: typeof p.hideValues === 'boolean' ? p.hideValues : DEFAULT_PREFS.hideValues,
      reduceMotion:
        typeof p.reduceMotion === 'boolean' ? p.reduceMotion : DEFAULT_PREFS.reduceMotion,
      notifDue: typeof p.notifDue === 'boolean' ? p.notifDue : DEFAULT_PREFS.notifDue,
      notifInvoice:
        typeof p.notifInvoice === 'boolean' ? p.notifInvoice : DEFAULT_PREFS.notifInvoice,
      notifProj: typeof p.notifProj === 'boolean' ? p.notifProj : DEFAULT_PREFS.notifProj,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: V2Prefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* Armazenamento indisponível: a pref vale só nesta sessão. */
  }
}
