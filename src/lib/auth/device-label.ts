/**
 * Rótulo amigável do aparelho a partir do user-agent (rodada 3,
 * entrega 4) — módulo puro, sem dependências, testável isolado.
 *
 * Exemplos: "iPhone · Safari", "iPad · Safari", "Celular Android ·
 * Chrome", "Tablet Android · Chrome", "Mac · Safari",
 * "Computador Windows · Edge", "Computador · Firefox".
 *
 * É só um rótulo para a pessoa reconhecer o aparelho na lista de
 * sessões — não é fingerprint nem prova de identidade. Quando o UA não
 * diz nada reconhecível, o rótulo é honesto: "Aparelho desconhecido".
 */

function browserOf(ua: string): string | null {
  // Ordem importa: Edge/Opera/Samsung anunciam Chrome no UA; o Chrome
  // anuncia Safari. Por isso os mais específicos vêm primeiro.
  if (/Edg(iOS|A)?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
  if (/CriOS\//.test(ua)) return 'Chrome';
  if (/FxiOS\//.test(ua) || /Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return null;
}

function deviceOf(ua: string): string | null {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/iPod/.test(ua)) return 'iPod';
  if (/Android/.test(ua)) {
    // UA de tablet Android normalmente não traz "Mobile".
    return /Mobile/.test(ua) ? 'Celular Android' : 'Tablet Android';
  }
  if (/Windows/.test(ua)) return 'Computador Windows';
  // iPadOS moderno se anuncia como Macintosh com toque — sem o dado de
  // toque no servidor, "Mac" é o rótulo honesto do que o UA diz.
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Computador Linux';
  if (/Mobile/.test(ua)) return 'Celular';
  if (/Tablet/.test(ua)) return 'Tablet';
  return null;
}

/** "iPhone · Safari" etc.; sem UA reconhecível, "Aparelho desconhecido". */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? '').trim();
  if (!ua) return 'Aparelho desconhecido';
  const device = deviceOf(ua);
  const browser = browserOf(ua);
  if (device && browser) return `${device} · ${browser}`;
  if (device) return device;
  if (browser) return `Aparelho · ${browser}`;
  return 'Aparelho desconhecido';
}
