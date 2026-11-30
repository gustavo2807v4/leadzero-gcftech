/** Regras de horário das reuniões. Tudo em horário de Brasília. */
const TZ = 'America/Sao_Paulo';
const OPEN_MIN = 9 * 60;
const CLOSE_MIN = 20 * 60;
/** Almoço: nenhuma reunião pode cruzar este intervalo. */
const LUNCH_START_MIN = 12 * 60;
const LUNCH_END_MIN = 13 * 60 + 30;
const SLOT_MIN = 30;
const MAX_DAYS_AHEAD = 30;
const LISTED_DAYS = 14;
const DAY_MS = 86_400_000;

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, ...options });
const dayFmt = fmt({ weekday: 'long', day: '2-digit', month: '2-digit' });
const timeFmt = fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const isoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** "2026-11-26" no fuso de Brasília. */
const isoDate = (d: Date) => isoFmt.format(d);
const localTime = (d: Date) => timeFmt.format(d);
/** "quinta-feira, 26/11 às 10:00" */
export const describe = (d: Date) => `${dayFmt.format(d)} às ${timeFmt.format(d)}`;

/** Converte data e hora de Brasília em instante, mesmo que volte a existir horário de verão. */
function toInstant(date: string, time: string): Date | null {
  const utc = new Date(`${date}T${time}:00Z`);
  // Recusa datas como 30/02, que o JavaScript empurraria para março.
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== date) return null;
  const shown = new Date(`${isoDate(utc)}T${localTime(utc)}:00Z`);
  return new Date(utc.getTime() + (utc.getTime() - shown.getTime()));
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());

export type Slot = { ok: true; at: Date } | { ok: false; reason: string };

export function parseSlot(date: string, time: string, now: Date): Slot {
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  const at = valid ? toInstant(date, time) : null;
  if (!at) return { ok: false, reason: 'data ou hora inválida; use AAAA-MM-DD e HH:MM' };
  const today = isoDate(now);
  if (date <= today) return { ok: false, reason: 'só é possível marcar a partir de amanhã' };
  if (date > addDays(today, MAX_DAYS_AHEAD)) {
    return { ok: false, reason: `só é possível marcar nos próximos ${MAX_DAYS_AHEAD} dias` };
  }
  if (isWeekend(date)) return { ok: false, reason: 'não há reunião aos sábados e domingos' };
  const [h, m] = time.split(':').map(Number) as [number, number];
  const minutes = h * 60 + m;
  if (minutes < OPEN_MIN || minutes + SLOT_MIN > CLOSE_MIN) {
    return { ok: false, reason: 'o horário é das 09:00 às 20:00, com último início às 19:30' };
  }
  if (minutes < LUNCH_END_MIN && minutes + SLOT_MIN > LUNCH_START_MIN) {
    return { ok: false, reason: 'horário de almoço; de manhã o último início é 11:30 e à tarde o primeiro é 13:30' };
  }
  if (minutes % SLOT_MIN) return { ok: false, reason: 'os horários começam em hora cheia ou meia hora' };
  return { ok: true, at };
}

/** Dias úteis à frente com os horários já ocupados, para o prompt. */
export function listDays(now: Date, taken: Date[]): string {
  const today = isoDate(now);
  const lines: string[] = [];
  for (let i = 1; i <= LISTED_DAYS; i++) {
    const date = addDays(today, i);
    if (isWeekend(date)) continue;
    const busy = taken.filter((t) => isoDate(t) === date).map(localTime).sort();
    const label = dayFmt.format(toInstant(date, '12:00')!);
    lines.push(`- ${label} (${date}): ${busy.length ? `ocupado ${busy.join(', ')}` : 'livre'}`);
  }
  return lines.join('\n');
}

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * O dia e a hora aparecem nas últimas mensagens (oferecidos pela IA ou ditos pelo cliente)?
 * Sem isso a IA estaria escolhendo o horário no lugar do cliente.
 */
export function slotWasDiscussed(texts: string[], date: string, time: string, now: Date): boolean {
  const text = plain(texts.join('\n'));
  const [h, m] = time.split(':').map(Number) as [number, number];
  const half = m ? '(:30|h ?30| e meia|h e meia)' : '(:00|h00|h| ?horas?)?';
  const end = String.raw`(?![\d:]|h ?\d)`;
  const before = String.raw`(^|[^\d:/])`;
  const hour24 = new RegExp(`${before}0?${h}${half}${end}`);
  // "3 da tarde", "7 e meia da noite"
  const hour12 = h > 12 && new RegExp(`${before}${h - 12}${m ? half : '(:00|h)?'} ?(horas? )?da (tarde|noite)`);
  if (!hour24.test(text) && !(hour12 && hour12.test(text))) return false;

  const [, mo, d] = date.split('-').map(Number) as [number, number, number];
  const today = isoDate(now);
  const day = [
    WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!,
    String.raw`(^|\D)0?${d}/0?${mo}(\D|$)`,
    String.raw`dia 0?${d}(\D|$)`,
    date === addDays(today, 1) && 'amanha',
  ].filter(Boolean);
  return new RegExp(day.join('|')).test(text);
}
