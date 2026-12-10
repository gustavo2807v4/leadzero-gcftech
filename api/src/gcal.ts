import { setTimeout as sleep } from 'node:timers/promises';
import { bookableSlots, BOOKING_WINDOW_MS, SLOT_MS, toInstant } from './agenda.js';
import { config } from './config.js';
import * as db from './db.js';

/**
 * Google Agenda do Gustavo, pela API REST com OAuth (refresh token do próprio Gustavo).
 * - Compromissos dele bloqueiam horários (os eventos criados aqui não contam: o banco já os conhece).
 * - Cada reunião vira um evento; reunião no Meet ganha o link automático.
 * Se o Google falhar, a conversa segue: a agenda é um extra, nunca trava a IA.
 */

// Trocáveis só para os testes (Google simulado).
const API = process.env.GOOGLE_API_URL || 'https://www.googleapis.com/calendar/v3';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const TZ = 'America/Sao_Paulo';
const TIMEOUT_MS = 10_000;
/** Compromissos lidos há menos disso são reaproveitados. */
const BUSY_TTL_MS = 2 * 60_000;
/** Se o Google cair, a última leitura vale por até 1 hora. */
const BUSY_STALE_MS = 60 * 60_000;

export const calendarEnabled = () => !!config.google;

class GoogleError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

let token: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  const g = config.google!;
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: g.clientId, client_secret: g.clientSecret, refresh_token: g.refreshToken, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  // invalid_grant = token revogado ou vencido (app do Google em modo "Teste" vence em 7 dias).
  if (!res.ok || !body?.access_token) throw new GoogleError(res.status, `Google token ${res.status} ${body?.error ?? ''}`.trim());
  token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return token.value;
}

async function google<T>(method: string, path: string, body?: object): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401) token = null;
  // Só o código vai para o erro: a mensagem do Google pode repetir dados do evento.
  if (!res.ok) throw new GoogleError(res.status, `Google Agenda HTTP ${res.status}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

type GEvent = {
  id: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
  extendedProperties?: { private?: Record<string, string> };
  hangoutLink?: string;
  conferenceData?: { createRequest?: { status?: { statusCode?: string } } };
};

type Interval = { from: number; to: number };

/** Dia inteiro ("2026-12-24") começa e termina à meia-noite de Brasília. */
const edge = (t?: { dateTime?: string; date?: string }) =>
  t?.dateTime ? Date.parse(t.dateTime) : t?.date ? +(toInstant(t.date, '00:00') ?? NaN) : NaN;

/** Compromissos que ocupam o Gustavo: confirmados, marcados como "ocupado", não recusados, não criados pelo LeadZero. */
async function readBusy(from: Date, to: Date): Promise<Interval[]> {
  const out: Interval[] = [];
  for (const calendar of config.google!.busyCalendars) {
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: 'true',
        maxResults: '2500',
        fields: 'nextPageToken,items(id,status,transparency,start,end,attendees(self,responseStatus),extendedProperties)',
        ...(pageToken && { pageToken }),
      });
      const page = await google<{ items?: GEvent[]; nextPageToken?: string }>('GET', `/calendars/${encodeURIComponent(calendar)}/events?${q}`);
      for (const e of page.items ?? []) {
        if (e.status === 'cancelled' || e.transparency === 'transparent') continue;
        if (e.extendedProperties?.private?.leadzero) continue;
        if (e.attendees?.some((a) => a.self && a.responseStatus === 'declined')) continue;
        const interval = { from: edge(e.start), to: edge(e.end) };
        if (Number.isFinite(interval.from) && Number.isFinite(interval.to)) out.push(interval);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
  }
  return out;
}

let busyCache: { at: number; intervals: Interval[] } | null = null;
let busyLoading: Promise<Interval[]> | null = null;

/** Compromissos dos próximos dias, com cache; [] se o Google não responde e não há leitura recente. */
async function busy(onError: (err: unknown) => void): Promise<Interval[]> {
  if (busyCache && Date.now() - busyCache.at < BUSY_TTL_MS) return busyCache.intervals;
  busyLoading ??= readBusy(new Date(), new Date(Date.now() + BOOKING_WINDOW_MS))
    .then((intervals) => {
      busyCache = { at: Date.now(), intervals };
      return intervals;
    })
    .finally(() => {
      busyLoading = null;
    });
  try {
    return await busyLoading;
  } catch (err) {
    onError(err);
    return busyCache && Date.now() - busyCache.at < BUSY_STALE_MS ? busyCache.intervals : [];
  }
}

const overlaps = (start: number, list: Interval[]) => list.some((i) => i.from < start + SLOT_MS && i.to > start);

/** Horários marcáveis que batem com algum compromisso do Gustavo. */
export async function calendarBlockedSlots(now: Date, onError: (err: unknown) => void): Promise<Date[]> {
  if (!config.google) return [];
  const list = await busy(onError);
  return list.length ? bookableSlots(now).filter((s) => overlaps(+s, list)) : [];
}

/** O horário bate com um compromisso do Gustavo? Lê a agenda de novo (sem cache) para não marcar em cima. */
export async function isCalendarBusy(at: Date, onError: (err: unknown) => void): Promise<boolean> {
  if (!config.google) return false;
  try {
    const list = await readBusy(new Date(+at - 24 * 3_600_000), new Date(+at + SLOT_MS + 24 * 3_600_000));
    return overlaps(+at, list);
  } catch (err) {
    onError(err);
    return busyCache ? overlaps(+at, busyCache.intervals) : false;
  }
}

/** Ao marcar, o próximo prompt já precisa ver a agenda atualizada. */
export const forgetBusy = () => {
  busyCache = null;
};

type SyncMeeting = NonNullable<Awaited<ReturnType<typeof db.meetingForSync>>>;

function eventBody(m: SyncMeeting) {
  const start = m.slot!;
  const meet = m.format === 'MEET';
  return {
    summary: `Reunião GCF Tech: ${m.name} (${m.business})`,
    description: [
      meet ? 'Google Meet (o link já foi enviado ao cliente pelo WhatsApp)' : 'Ligação no WhatsApp da GCF Tech',
      '',
      `Precisa de: ${m.need}`,
      m.summary,
      '',
      `WhatsApp: https://wa.me/${m.conversation.phone}`,
      'Marcada pelo LeadZero.',
    ]
      .filter((l) => l !== null)
      .join('\n'),
    location: meet ? undefined : `WhatsApp: wa.me/${m.conversation.phone}`,
    start: { dateTime: start.toISOString(), timeZone: TZ },
    end: { dateTime: new Date(+start + SLOT_MS).toISOString(), timeZone: TZ },
    extendedProperties: { private: { leadzero: '1', meetingId: String(m.id), format: m.format } },
  };
}

const calPath = () => `/calendars/${encodeURIComponent(config.google!.calendarId)}/events`;

/** O Google às vezes devolve o Meet como "pendente"; busca de novo até o link aparecer. */
async function waitMeetLink(event: GEvent): Promise<string | null> {
  let e = event;
  for (let i = 0; i < 4 && !e.hangoutLink && e.conferenceData?.createRequest?.status?.statusCode === 'pending'; i++) {
    await sleep(1_500);
    e = await google<GEvent>('GET', `${calPath()}/${encodeURIComponent(e.id)}`);
  }
  return e.hangoutLink ?? null;
}

async function createEvent(m: SyncMeeting): Promise<{ id: string; meetLink: string | null }> {
  const meet = m.format === 'MEET';
  const body = {
    ...eventBody(m),
    ...(meet && { conferenceData: { createRequest: { requestId: `leadzero-${m.id}-${Date.now()}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } } }),
  };
  const event = await google<GEvent>('POST', `${calPath()}?conferenceDataVersion=1`, body);
  return { id: event.id, meetLink: meet ? await waitMeetLink(event) : null };
}

async function deleteEvent(id: string): Promise<void> {
  try {
    await google('DELETE', `${calPath()}/${encodeURIComponent(id)}`);
  } catch (err) {
    // Já apagado (pelo Gustavo, por exemplo): nada a fazer.
    if (!(err instanceof GoogleError && [404, 410].includes(err.status))) throw err;
  }
}

/** Leva uma reunião para a agenda: cria, atualiza ou apaga o evento. */
async function syncOnce(id: number): Promise<void> {
  const m = await db.meetingForSync(id);
  if (!m || m.calendarSyncedAt) return;
  const future = !!m.slot && +m.slot > Date.now();

  if (!future) {
    if (m.calendarEventId) await deleteEvent(m.calendarEventId);
    await db.calendarSynced(id, m.updatedAt, null, null);
    return;
  }

  if (m.calendarEventId) {
    let current: GEvent | null = null;
    try {
      current = await google<GEvent>('GET', `${calPath()}/${encodeURIComponent(m.calendarEventId)}`);
    } catch (err) {
      if (!(err instanceof GoogleError && [404, 410].includes(err.status))) throw err;
    }
    const sameFormat = current?.extendedProperties?.private?.format === m.format;
    if (current && current.status !== 'cancelled' && sameFormat) {
      // Mesmo formato: só muda horário e texto; o link do Meet continua o mesmo.
      const updated = await google<GEvent>('PATCH', `${calPath()}/${encodeURIComponent(m.calendarEventId)}`, eventBody(m));
      await db.calendarSynced(id, m.updatedAt, updated.id, m.format === 'MEET' ? (updated.hangoutLink ?? m.meetLink) : null);
      return;
    }
    // Trocou o formato (ou o evento sumiu): começa de novo, para o Meet entrar ou sair por inteiro.
    if (current) await deleteEvent(m.calendarEventId);
  }
  const created = await createEvent(m);
  await db.calendarSynced(id, m.updatedAt, created.id, created.meetLink);
}

/** Uma sincronização por reunião de cada vez: a resposta da IA e a rodada periódica não criam evento duplicado. */
const inFlight = new Map<number, Promise<void>>();

export function syncMeeting(id: number): Promise<void> {
  const next = (inFlight.get(id) ?? Promise.resolve()).catch(() => {}).then(() => syncOnce(id));
  inFlight.set(id, next);
  void next
    .catch(() => {})
    .finally(() => {
      if (inFlight.get(id) === next) inFlight.delete(id);
    });
  return next;
}

/** Rodada periódica: tudo o que ficou pendente (inclusive reuniões de antes da integração). */
export async function syncPending(onError: (err: unknown) => void): Promise<number> {
  if (!config.google) return 0;
  let done = 0;
  for (const id of await db.meetingsToSync()) {
    try {
      await syncMeeting(id);
      done++;
    } catch (err) {
      onError(err);
      // Google fora do ar: tenta o resto na próxima rodada.
      if (!(err instanceof GoogleError) || err.status === 0 || err.status >= 500 || err.status === 429) break;
    }
  }
  if (done) forgetBusy();
  return done;
}
