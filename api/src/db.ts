import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, type Author } from '../generated/prisma/client.js';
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

export type MeetingInfo = { name: string; business: string; need: string };
export type NoticeKind = 'nova' | 'remarcada' | 'cancelada';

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

/** Cada conversa tem no máximo uma reunião futura: marcar de novo muda o horário. */
export async function bookMeeting(
  conversationId: number,
  at: Date,
  info: MeetingInfo,
  notice: (kind: NoticeKind, phone: string, previous?: Date) => string,
): Promise<'nova' | 'remarcada' | 'mesma' | 'ocupado'> {
  const phone = await phoneOf(conversationId);
  const current = await currentMeeting(conversationId);
  if (current?.slot?.getTime() === at.getTime()) return 'mesma';
  try {
    if (current) {
      const pendingNotice = notice('remarcada', phone, current.startsAt);
      await prisma.meeting.update({ where: { id: current.id }, data: { startsAt: at, slot: at, ...info, pendingNotice } });
      return 'remarcada';
    }
    const pendingNotice = notice('nova', phone);
    await prisma.meeting.create({ data: { conversationId, startsAt: at, slot: at, ...info, pendingNotice } });
    return 'nova';
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'ocupado';
    throw err;
  }
}

export async function cancelMeeting(
  conversationId: number,
  notice: (m: MeetingInfo & { startsAt: Date }, phone: string) => string,
): Promise<boolean> {
  const current = await currentMeeting(conversationId);
  if (!current) return false;
  const pendingNotice = notice(current, await phoneOf(conversationId));
  await prisma.meeting.update({ where: { id: current.id }, data: { slot: null, pendingNotice } });
  return true;
}

export function pendingNotices() {
  return prisma.meeting.findMany({
    where: { pendingNotice: { not: null } },
    orderBy: { id: 'asc' },
    select: { id: true, pendingNotice: true },
  });
}

/** Só limpa se o aviso não mudou enquanto era enviado. */
export async function noticeSent(id: number, text: string): Promise<void> {
  await prisma.meeting.updateMany({ where: { id, pendingNotice: text }, data: { pendingNotice: null } });
}
