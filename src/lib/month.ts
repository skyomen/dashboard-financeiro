/** Utilidades de mês ('YYYY-MM') e formatação pt-BR. */

export function toMonthKey(year: number, monthIndex0: number): string {
  const y = year + Math.floor(monthIndex0 / 12);
  const m = ((monthIndex0 % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function parseMonthKey(key: string): { year: number; monthIndex0: number } {
  const [y, m] = key.split('-').map(Number);
  return { year: y || 2026, monthIndex0: (m || 1) - 1 };
}

export function addMonths(key: string, delta: number): string {
  const { year, monthIndex0 } = parseMonthKey(key);
  return toMonthKey(year, monthIndex0 + delta);
}

export function currentMonthKey(): string {
  const now = new Date();
  return toMonthKey(now.getFullYear(), now.getMonth());
}

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTHS_PT_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export function monthLabel(key: string, short = false): string {
  const { year, monthIndex0 } = parseMonthKey(key);
  const name = short ? MONTHS_PT_SHORT[monthIndex0] : MONTHS_PT[monthIndex0];
  return short ? `${name} ${String(year).slice(2)}` : `${name} de ${year}`;
}

export function monthShort(key: string): string {
  return MONTHS_PT_SHORT[parseMonthKey(key).monthIndex0];
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatBRLShort(value: number): string {
  return `R$ ${(value / 1000).toFixed(1).replace('.', ',')}k`;
}

/** Variação determinística (pseudo-aleatória) para um mês — mesma entrada, mesma saída. */
export function monthSeed(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000; // 0..1
}
