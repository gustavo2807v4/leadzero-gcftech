import { canRemindNow, localHour, REMINDER_MS } from './agenda.js';
import { formatNotice } from './assistant.js';
import * as db from './db.js';

export type Reminder = { meetingId: number; conversationId: number; number: string; text: string };

/** Texto fixo, sem IA: o lembrete precisa sair certo mesmo se a IA estiver fora. */
export function reminderText(m: { name: string; slot: Date; format: 'WHATSAPP' | 'MEET'; meetLink?: string | null }): string {
  const first = m.name.trim().split(/\s+/)[0] ?? '';
  const how =
    m.format === 'WHATSAPP'
      ? 'por ligação aqui no WhatsApp, deste mesmo número.'
      : m.meetLink
        ? `pelo Google Meet. O link é este:\n${m.meetLink}\n`
        : 'pelo Google Meet. O Gustavo te manda o link por aqui antes de começar.';
  return `Oi${first ? `, ${first}` : ''}! Passando para lembrar da sua conversa com o Gustavo hoje às ${localHour(m.slot)}, ${how}${how.endsWith('\n') ? '' : ' '}Se precisar remarcar, é só me avisar por aqui.`;
}

/** Lembrete para o Gustavo, no mesmo formato dos avisos de reunião. */
export function ownerReminderText(
  m: { name: string; business: string; need: string; summary: string | null; slot: Date; format: 'WHATSAPP' | 'MEET'; meetLink?: string | null },
  phone: string,
): string {
  return [
    `⏰ Lembrete: reunião hoje às ${localHour(m.slot)}`,
    `Formato: ${formatNotice(m.format, m.meetLink)}`,
    `Cliente: ${m.name}`,
    `Negócio: ${m.business}`,
    `Precisa de: ${m.need}`,
    m.summary,
    `WhatsApp: wa.me/${phone}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Lembretes que vencem agora, já marcados como enviados no banco.
 * O do Gustavo vira um aviso (sai pela fila de avisos) e vale mesmo em modo humano.
 * O do cliente fica de fora em modo humano: a equipe está conversando com ele.
 */
export async function dueReminders(now = new Date()): Promise<{ leads: Reminder[]; owner: number }> {
  if (!canRemindNow(now)) return { leads: [], owner: 0 };
  const due: Reminder[] = [];
  let owner = 0;
  for (const m of await db.meetingsToRemind(new Date(now.getTime() + REMINDER_MS))) {
    const slot = m.slot!;
    if (!m.ownerRemindedAt && (await db.remindOwner(m.id, slot, m.conversationId, ownerReminderText({ ...m, slot }, m.conversation.phone)))) owner++;
    if (m.remindedAt) continue;
    if (await db.isHumanMode(m.conversationId)) continue;
    if (!(await db.claimReminder(m.id, m.slot!))) continue;
    due.push({ meetingId: m.id, conversationId: m.conversationId, number: m.conversation.phone, text: reminderText({ ...m, slot: m.slot! }) });
  }
  return { leads: due, owner };
}
