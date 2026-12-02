import { canRemindNow, localHour, REMINDER_MS } from './agenda.js';
import * as db from './db.js';

export type Reminder = { meetingId: number; conversationId: number; number: string; text: string };

/** Texto fixo, sem IA: o lembrete precisa sair certo mesmo se a IA estiver fora. */
export function reminderText(m: { name: string; slot: Date; format: 'WHATSAPP' | 'MEET' }): string {
  const first = m.name.trim().split(/\s+/)[0] ?? '';
  const how =
    m.format === 'MEET'
      ? 'pelo Google Meet. O Gustavo te manda o link por aqui antes de começar.'
      : 'por ligação aqui no WhatsApp, deste mesmo número.';
  return `Oi${first ? `, ${first}` : ''}! Passando para lembrar da sua conversa com o Gustavo hoje às ${localHour(m.slot)}, ${how} Se precisar remarcar, é só me avisar por aqui.`;
}

/**
 * Lembretes que vencem agora, já marcados como enviados no banco.
 * Quem estiver em modo humano fica de fora: a equipe está conversando com o cliente.
 */
export async function dueReminders(now = new Date()): Promise<Reminder[]> {
  if (!canRemindNow(now)) return [];
  const due: Reminder[] = [];
  for (const m of await db.meetingsToRemind(new Date(now.getTime() + REMINDER_MS))) {
    if (await db.isHumanMode(m.conversationId)) continue;
    if (!(await db.claimReminder(m.id, m.slot!))) continue;
    due.push({ meetingId: m.id, conversationId: m.conversationId, number: m.conversation.phone, text: reminderText({ ...m, slot: m.slot! }) });
  }
  return due;
}
