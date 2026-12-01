const dayFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
const hourFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const shortDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });

export const fmtHour = (d: Date) => hourFmt.format(d);
export const fmtDay = (d: Date) => dayFmt.format(d).replace('.', '');
export const fmtShortDay = (d: Date) => shortDay.format(d);
export const fmtWhen = (d: Date) => `${fmtDay(d)} · ${fmtHour(d)}`;
export const pct = (v: number) => `${Math.round(v * 100)}%`;

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "agora", "há 12 min", "15:42", "ontem", "seg 30/11". */
export function fmtAgo(d: Date, now: Date): string {
  const min = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (sameDay(d, now)) return fmtHour(d);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'ontem';
  return fmtShortDay(d);
}

export function initials(name: string): string {
  const parts = name.split(' ').filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.at(-1)?.[0] ?? '')).toUpperCase();
}

export function delta(current: number, previous: number): number {
  return previous ? (current - previous) / previous : 0;
}
