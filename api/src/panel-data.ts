/**
 * Monta os dados do painel no mesmo formato da demonstração (panel/src/data/types.ts).
 * Funções puras: recebem as linhas do banco e o "agora".
 */

type Author = 'CUSTOMER' | 'AI' | 'HUMAN';
type Format = 'WHATSAPP' | 'MEET';

export type Rows = {
  conversations: { id: number; phone: string; name: string | null; humanUntil: Date | null; createdAt: Date }[];
  messages: { id: number; conversationId: number; author: Author; text: string; sentAt: Date }[];
  meetings: {
    id: number;
    conversationId: number;
    startsAt: Date;
    slot: Date | null;
    name: string;
    business: string;
    need: string;
    format: Format;
    summary: string | null;
    meetLink?: string | null;
    createdAt: Date;
  }[];
  notices: { id: number; conversationId: number | null; kind: string; text: string; createdAt: Date }[];
};

const TZ = 'America/Sao_Paulo';
const DAY = 86_400_000;
const PERIOD_DAYS = 14;
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourWeekday = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23', weekday: 'short' });

/** Fora do horário comercial: antes das 8h, depois das 18h ou no fim de semana (Brasília). */
function afterHours(d: Date): boolean {
  const parts = Object.fromEntries(hourWeekday.formatToParts(d).map((p) => [p.type, p.value]));
  const h = Number(parts.hour);
  return parts.weekday === 'Sat' || parts.weekday === 'Sun' || h < 8 || h >= 18;
}

/** "Empresa: Padaria Sol\nCargo: dono" -> { Empresa: 'Padaria Sol', Cargo: 'dono' } */
function parseSummary(text: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (text ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0 && line.slice(i + 1).trim()) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

const NOTICE_KINDS = ['pedido_de_contato', 'reclamacao', 'duvida', 'negociacao', 'outro'] as const;
type NoticeKind = 'reuniao' | (typeof NOTICE_KINDS)[number];

function noticeKind(kind: string): NoticeKind {
  if (kind === 'reuniao' || kind === 'lembrete') return 'reuniao';
  const reason = kind.replace(/^recado:/, '');
  return (NOTICE_KINDS as readonly string[]).includes(reason) ? (reason as NoticeKind) : 'outro';
}

/** Título sem o emoji do WhatsApp; detalhe sem a linha do link (o painel já liga à conversa). */
function splitNotice(text: string): { title: string; detail: string } {
  const [first = '', ...rest] = text.split('\n');
  return {
    title: first.replace(/^[^\p{L}\p{N}]+/u, '').trim(),
    detail: rest.filter((l) => !l.startsWith('WhatsApp:')).join(' · '),
  };
}

const INVITE = /(marcar|agendar)[^.?!]{0,60}(conversa|reuni)|reuni[aã]o com o gustavo|conversa com o gustavo/i;

function stageOf(customerCount: number, aiTexts: string[], hasMeeting: boolean) {
  if (hasMeeting) return 'reuniao' as const;
  if (aiTexts.some((t) => INVITE.test(t))) return 'convidado' as const;
  if (customerCount <= 1) return 'novo' as const;
  return 'qualificando' as const;
}

/** Tempo médio entre a mensagem do cliente e a resposta da IA (ignora pausas maiores que 5 min). */
function responseSeconds(threads: Rows['messages'][], from: number, to: number): number {
  const gaps: number[] = [];
  for (const messages of threads) {
    let pending: Date | null = null;
    for (const m of messages) {
      if (m.author === 'CUSTOMER') pending ??= m.sentAt;
      else if (m.author === 'AI' && pending) {
        const gap = +m.sentAt - +pending;
        if (gap >= 0 && gap < 5 * 60_000 && +m.sentAt >= from && +m.sentAt < to) gaps.push(gap);
        pending = null;
      } else pending = null;
    }
  }
  return gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length / 1000) * 10) / 10 : 0;
}

export function buildDataset(rows: Rows, now: Date, internalNumbers: string[] = []) {
  // Números internos (teste/equipe): a conversa aparece só no filtro "Teste" e fica fora de toda métrica.
  const internalPhones = new Set(internalNumbers);
  const internalIds = new Set(rows.conversations.filter((c) => internalPhones.has(c.phone)).map((c) => c.id));
  const isInternal = (conversationId: number) => internalIds.has(conversationId);

  const byConv = new Map<number, Rows['messages']>();
  for (const m of [...rows.messages].sort((a, b) => a.id - b.id)) {
    byConv.set(m.conversationId, [...(byConv.get(m.conversationId) ?? []), m]);
  }
  const active = rows.meetings.filter((m) => m.slot);
  const latestMeeting = new Map<number, Rows['meetings'][number]>();
  for (const m of [...rows.meetings].sort((a, b) => +a.createdAt - +b.createdAt)) latestMeeting.set(m.conversationId, m);

  // Cada aviso vira um marcador na conversa, logo depois da última mensagem anterior a ele.
  const events = new Map<number, { kind: string; label: string }>();
  for (const n of rows.notices) {
    // O lembrete do Gustavo não é um acontecimento da conversa.
    if (n.conversationId === null || n.kind === 'lembrete') continue;
    const msgs = byConv.get(n.conversationId) ?? [];
    const before = msgs.findLast((m) => +m.sentAt <= +n.createdAt) ?? msgs.at(-1);
    if (!before) continue;
    const { title } = splitNotice(n.text);
    const when = /^Quando: (.+)$/m.exec(n.text)?.[1];
    const kind =
      n.kind !== 'reuniao' ? 'recado' : /cancelada/i.test(title) ? 'cancelada' : /alterada/i.test(title) ? 'remarcada' : 'reuniao';
    events.set(before.id, { kind, label: when ? `${title}: ${when}` : title });
  }

  const conversations = rows.conversations
    .map((c) => {
      const msgs = byConv.get(c.id) ?? [];
      const meeting = latestMeeting.get(c.id);
      const lastReply = msgs.findLastIndex((m) => m.author !== 'CUSTOMER');
      const summary = parseSummary(meeting?.summary ?? null);
      return {
        id: String(c.id),
        phone: c.phone,
        internal: isInternal(c.id),
        name: meeting?.name ?? c.name ?? `Contato ${c.phone.slice(-4)}`,
        business: meeting?.business ?? '',
        segment: summary.Segmento ?? '',
        stage: stageOf(
          msgs.filter((m) => m.author === 'CUSTOMER').length,
          msgs.filter((m) => m.author === 'AI').map((m) => m.text),
          active.some((m) => m.conversationId === c.id),
        ),
        humanUntil: c.humanUntil,
        unread: msgs.slice(lastReply + 1).filter((m) => m.author === 'CUSTOMER').length,
        messages: msgs.map((m) => ({ id: String(m.id), author: m.author, text: m.text, sentAt: m.sentAt, event: events.get(m.id) })),
      };
    })
    .filter((c) => c.messages.length)
    .sort((a, b) => +b.messages.at(-1)!.sentAt - +a.messages.at(-1)!.sentAt);

  const meetings = active
    .filter((m) => !isInternal(m.conversationId))
    .map((m) => ({
      id: String(m.id),
      conversationId: String(m.conversationId),
      startsAt: m.slot!,
      format: m.format,
      name: m.name,
      business: m.business,
      need: m.need,
      summary: parseSummary(m.summary),
      meetLink: m.meetLink,
    }))
    .sort((a, b) => +a.startsAt - +b.startsAt);

  const notices = rows.notices
    .filter((n) => n.conversationId !== null && !isInternal(n.conversationId))
    .map((n) => ({ id: String(n.id), conversationId: String(n.conversationId), kind: noticeKind(n.kind), ...splitNotice(n.text), createdAt: n.createdAt }))
    .sort((a, b) => +b.createdAt - +a.createdAt);

  // Últimos 14 dias, do mais antigo para hoje, no calendário de Brasília.
  const days = Array.from({ length: PERIOD_DAYS }, (_, i) => new Date(+now - (PERIOD_DAYS - 1 - i) * DAY));
  const keys = days.map((d) => isoDay.format(d));
  const count = (dates: Date[], key: string) => dates.filter((d) => isoDay.format(d) === key).length;
  const created = rows.conversations.filter((c) => !isInternal(c.id)).map((c) => c.createdAt);
  const booked = rows.meetings.filter((m) => !isInternal(m.conversationId)).map((m) => m.createdAt);
  const daily = days.map((day, i) => ({ day, leads: count(created, keys[i]!), meetings: count(booked, keys[i]!) }));

  const start = +now - PERIOD_DAYS * DAY;
  const prevStart = start - PERIOD_DAYS * DAY;
  const inPeriod = (d: Date, from: number, to: number) => +d >= from && +d < to;
  const periodConvs = rows.conversations.filter((c) => !isInternal(c.id) && inPeriod(c.createdAt, start, +now + 1));
  const ids = new Set(periodConvs.map((c) => c.id));
  const customerCount = (id: number) => (byConv.get(id) ?? []).filter((m) => m.author === 'CUSTOMER').length;
  const threads = [...byConv.entries()].filter(([id]) => !isInternal(id)).map(([, msgs]) => msgs);

  return {
    now,
    conversations,
    meetings,
    notices,
    daily,
    funnel: [
      { label: 'Conversas iniciadas', value: periodConvs.length },
      { label: 'Continuaram a conversa', value: periodConvs.filter((c) => customerCount(c.id) >= 3).length },
      { label: 'Receberam convite', value: conversations.filter((c) => ids.has(Number(c.id)) && ['convidado', 'reuniao'].includes(c.stage)).length },
      { label: 'Reunião marcada', value: new Set(rows.meetings.filter((m) => ids.has(m.conversationId)).map((m) => m.conversationId)).size },
    ],
    aiResponseSeconds: responseSeconds(threads, start, +now + 1),
    afterHoursShare: periodConvs.length ? periodConvs.filter((c) => afterHours(c.createdAt)).length / periodConvs.length : 0,
    previous: {
      leads: rows.conversations.filter((c) => !isInternal(c.id) && inPeriod(c.createdAt, prevStart, start)).length,
      meetings: rows.meetings.filter((m) => !isInternal(m.conversationId) && inPeriod(m.createdAt, prevStart, start)).length,
      aiResponseSeconds: responseSeconds(threads, prevStart, start),
    },
  };
}
