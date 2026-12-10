import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, type Author, type MeetingFormat } from '../generated/prisma/client.js';
import { config } from './config.js';

// O adapter grava datas sem fuso: a sessão precisa estar em UTC, seja qual for o fuso do servidor.
const adapter = new PrismaPg({ connectionString: config.databaseUrl, max: 5, options: '-c TimeZone=UTC' });
const prisma = new PrismaClient({ adapter });

const HISTORY = 20;
/** Pausa sem prazo (#humano): só sai com #ia. */
const FOREVER = new Date('9999-12-31T00:00:00Z');

export const closeDb = () => prisma.$disconnect();
export const pingDb = () => prisma.$queryRaw`SELECT 1`;

export async function getConversation(phone: string, name?: string): Promise<number> {
  const { id } = await prisma.conversation.upsert({
    where: { phone },
    create: { phone, name },
    update: name ? { name } : {},
    select: { id: true },
  });
  return id;
}

/** Devolve false se a mensagem já estava gravada. */
export async function saveMessage(
  conversationId: number,
  m: { waId: string; author: Author; text: string; sentAt: Date },
): Promise<boolean> {
  const { count } = await prisma.message.createMany({ data: [{ conversationId, ...m }], skipDuplicates: true });
  return count === 1;
}

export async function isHumanMode(conversationId: number): Promise<boolean> {
  const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { humanUntil: true } });
  return !!c?.humanUntil && c.humanUntil > new Date();
}

/** Uma pessoa respondeu: pausa até `until`, sem encurtar uma pausa maior já em vigor. */
export async function pauseUntil(conversationId: number, until: Date): Promise<void> {
  await prisma.conversation.updateMany({
    where: { id: conversationId, OR: [{ humanUntil: null }, { humanUntil: { lt: until } }] },
    data: { humanUntil: until },
  });
}

export const pauseForever = (conversationId: number) => pauseUntil(conversationId, FOREVER);

export async function resumeAI(conversationId: number): Promise<void> {
  await prisma.conversation.update({ where: { id: conversationId }, data: { humanUntil: null } });
}

/** Últimas mensagens, da mais antiga para a mais nova. */
export async function getHistory(conversationId: number) {
  const rows = await prisma.message.findMany({
    where: { conversationId },
    orderBy: { id: 'desc' },
    take: HISTORY,
    select: { id: true, author: true, text: true },
  });
  return rows.reverse();
}

export type MeetingInfo = { name: string; business: string; need: string; format: MeetingFormat };
export type NoticeKind = 'nova' | 'alterada' | 'cancelada';

/** Horários já ocupados, de todos os leads. */
export async function takenSlots(): Promise<Date[]> {
  const rows = await prisma.meeting.findMany({ where: { slot: { gt: new Date() } }, select: { slot: true } });
  return rows.map((r) => r.slot!);
}

export function currentMeeting(conversationId: number) {
  return prisma.meeting.findFirst({ where: { conversationId, slot: { gt: new Date() } }, orderBy: { slot: 'asc' } });
}

async function phoneOf(conversationId: number): Promise<string> {
  const c = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { phone: true } });
  return c.phone;
}

/** Cada conversa tem no máximo uma reunião futura: marcar de novo muda horário ou formato. */
export async function bookMeeting(
  conversationId: number,
  at: Date,
  info: MeetingInfo & { summary: string | null },
  notice: (kind: NoticeKind, phone: string, previous?: { startsAt: Date; format: MeetingFormat }) => string,
): Promise<'nova' | 'alterada' | 'mesma' | 'ocupado'> {
  const phone = await phoneOf(conversationId);
  const current = await currentMeeting(conversationId);
  if (current?.slot?.getTime() === at.getTime() && current.format === info.format) return 'mesma';
  const kind = current ? 'alterada' : 'nova';
  try {
    // Reunião e aviso juntos: não existe reunião sem aviso, nem aviso de reunião que não foi gravada.
    await prisma.$transaction(async (tx) => {
      if (current) {
        await tx.meeting.update({
          where: { id: current.id },
          data: { startsAt: at, slot: at, ...info, remindedAt: null, ownerRemindedAt: null, calendarSyncedAt: null },
        });
      } else {
        await tx.meeting.create({ data: { conversationId, startsAt: at, slot: at, ...info } });
      }
      await tx.notice.create({ data: { conversationId, kind: 'reuniao', text: notice(kind, phone, current ?? undefined) } });
    });
    return kind;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'ocupado';
    throw err;
  }
}

export async function cancelMeeting(
  conversationId: number,
  notice: (m: MeetingInfo & { startsAt: Date; summary: string | null }, phone: string) => string,
): Promise<boolean> {
  const current = await currentMeeting(conversationId);
  if (!current) return false;
  const text = notice(current, await phoneOf(conversationId));
  await prisma.$transaction([
    prisma.meeting.update({ where: { id: current.id }, data: { slot: null, calendarSyncedAt: null } }),
    prisma.notice.create({ data: { conversationId, kind: 'reuniao', text } }),
  ]);
  return true;
}

/**
 * Recado para o Gustavo fora de reunião. Devolve false se o mesmo tipo de recado
 * desta conversa já foi registrado há pouco (a IA às vezes repete a chamada).
 */
export async function addNotice(conversationId: number, kind: string, text: (phone: string) => string): Promise<boolean> {
  const recent = await prisma.notice.findFirst({
    where: { conversationId, kind, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } },
    select: { id: true },
  });
  if (recent) return false;
  await prisma.notice.create({ data: { conversationId, kind, text: text(await phoneOf(conversationId)) } });
  return true;
}

export function pendingNotices() {
  return prisma.notice.findMany({ where: { sentAt: null }, orderBy: { id: 'asc' }, select: { id: true, text: true } });
}

export async function noticeSent(id: number): Promise<void> {
  await prisma.notice.update({ where: { id }, data: { sentAt: new Date() } });
}

/** Reuniões que começam até `until` e ainda falta algum lembrete (do cliente ou do Gustavo). */
export function meetingsToRemind(until: Date) {
  return prisma.meeting.findMany({
    where: { OR: [{ remindedAt: null }, { ownerRemindedAt: null }], slot: { gt: new Date(), lte: until } },
    orderBy: { slot: 'asc' },
    select: {
      id: true,
      conversationId: true,
      slot: true,
      name: true,
      business: true,
      need: true,
      format: true,
      summary: true,
      meetLink: true,
      remindedAt: true,
      ownerRemindedAt: true,
      conversation: { select: { phone: true } },
    },
  });
}

/** Lembrete do Gustavo: marca e cria o aviso juntos, para não sair duas vezes nem se perder. */
export async function remindOwner(id: number, slot: Date, conversationId: number, text: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.meeting.updateMany({ where: { id, slot, ownerRemindedAt: null }, data: { ownerRemindedAt: new Date() } });
    if (count === 1) await tx.notice.create({ data: { conversationId, kind: 'lembrete', text } });
    return count === 1;
  });
}

/** Marca o lembrete como enviado; false se outra rodada já pegou ou a reunião mudou de horário. */
export async function claimReminder(id: number, slot: Date): Promise<boolean> {
  const { count } = await prisma.meeting.updateMany({ where: { id, slot, remindedAt: null }, data: { remindedAt: new Date() } });
  return count === 1;
}

/** O envio falhou: a próxima rodada tenta de novo. */
export async function releaseReminder(id: number): Promise<void> {
  await prisma.meeting.update({ where: { id }, data: { remindedAt: null } });
}

/** Tudo o que o painel mostra. Volume pequeno (um negócio, poucos leads por dia). */
export async function panelRows() {
  const [conversations, messages, meetings, notices] = await Promise.all([
    prisma.conversation.findMany({ select: { id: true, phone: true, name: true, humanUntil: true, createdAt: true } }),
    prisma.message.findMany({ select: { id: true, conversationId: true, author: true, text: true, sentAt: true } }),
    prisma.meeting.findMany({
      select: {
        id: true,
        conversationId: true,
        startsAt: true,
        slot: true,
        name: true,
        business: true,
        need: true,
        format: true,
        summary: true,
        meetLink: true,
        createdAt: true,
      },
    }),
    prisma.notice.findMany({ select: { id: true, conversationId: true, kind: true, text: true, createdAt: true } }),
  ]);
  return { conversations, messages, meetings, notices };
}

export async function panelPasswordHash(): Promise<string | null> {
  const row = await prisma.panelAccount.findUnique({ where: { id: 1 }, select: { passwordHash: true } });
  return row?.passwordHash ?? null;
}

export async function setPanelPassword(passwordHash: string): Promise<void> {
  await prisma.panelAccount.upsert({ where: { id: 1 }, create: { id: 1, passwordHash }, update: { passwordHash } });
}

export async function conversationExists(id: number): Promise<boolean> {
  return !!(await prisma.conversation.findUnique({ where: { id }, select: { id: true } }));
}

/** Reuniões cuja agenda precisa ser atualizada: futuras, ou canceladas que ainda têm evento. */
export async function meetingsToSync(): Promise<number[]> {
  const rows = await prisma.meeting.findMany({
    where: { calendarSyncedAt: null, OR: [{ slot: { gt: new Date() } }, { slot: null, calendarEventId: { not: null } }] },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export function meetingForSync(id: number) {
  return prisma.meeting.findUnique({
    where: { id },
    select: {
      id: true,
      slot: true,
      name: true,
      business: true,
      need: true,
      format: true,
      summary: true,
      calendarEventId: true,
      meetLink: true,
      calendarSyncedAt: true,
      updatedAt: true,
      conversation: { select: { phone: true } },
    },
  });
}

/**
 * Grava o evento. Só dá a agenda por atualizada se a reunião não mudou durante a sincronização;
 * se mudou, guarda o evento e a próxima rodada sincroniza de novo.
 */
export async function calendarSynced(id: number, readAt: Date, eventId: string | null, meetLink: string | null): Promise<void> {
  const { count } = await prisma.meeting.updateMany({
    where: { id, updatedAt: readAt },
    data: { calendarEventId: eventId, meetLink, calendarSyncedAt: new Date() },
  });
  if (!count) await prisma.meeting.update({ where: { id }, data: { calendarEventId: eventId, meetLink } });
}

export async function meetLinkOf(id: number): Promise<string | null> {
  const row = await prisma.meeting.findUnique({ where: { id }, select: { meetLink: true } });
  return row?.meetLink ?? null;
}
