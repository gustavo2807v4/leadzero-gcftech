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

/** "5511988887777" -> "+55 11 98888-7777" (só celular/fixo do Brasil; o resto fica como veio). */
export function fmtPhone(phone: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(phone);
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : phone;
}

export function delta(current: number, previous: number): number {
  return previous ? (current - previous) / previous : 0;
}
