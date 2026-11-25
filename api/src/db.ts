import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Author } from '../generated/prisma/client.js';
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
