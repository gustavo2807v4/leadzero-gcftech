import { describe, parseSlot } from './agenda.js';
import { askAI, type AIMessage, type ChatMessage, type OnRetry, type Tool, type ToolCall } from './ai.js';
import * as db from './db.js';
import { buildPrompt } from './prompt.js';

const MAX_STEPS = 4;
const str = { type: 'string' };

const tools: Tool[] = [
  {
    type: 'function',
    function: {
      name: 'marcar_reuniao',
      description: 'Marca a reunião do cliente com o Gustavo, ou muda o horário se já houver uma.',
      parameters: {
        type: 'object',
        properties: {
          data: { ...str, description: 'AAAA-MM-DD' },
          hora: { ...str, description: 'HH:MM, 24 horas' },
          nome: { ...str, description: 'Nome do cliente' },
          negocio: { ...str, description: 'Nome ou tipo do negócio' },
          necessidade: { ...str, description: 'O que o cliente precisa, em uma frase' },
        },
        required: ['data', 'hora', 'nome', 'negocio', 'necessidade'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'cancelar_reuniao',
      description: 'Cancela a reunião marcada deste cliente.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

/** Afirma que há reunião marcada. Usado para barrar confirmação sem reunião de verdade. */
const CLAIMS_BOOKING = /(está|esta|ficou|foi|fica|deixei|já)\s+(\S+\s+){0,2}(marcad|agendad|confirmad|remarcad)/i;

type Outcome = { ok: boolean; result: object; fallback?: string };
const refuse = (motivo: string): Outcome => ({ ok: false, result: { ok: false, motivo } });

const TITLES: Record<db.NoticeKind, string> = {
  nova: '📅 Nova reunião',
  remarcada: '🔁 Reunião remarcada',
  cancelada: '❌ Reunião cancelada',
};

function notice(kind: db.NoticeKind, info: db.MeetingInfo, phone: string, at: Date, previous?: Date): string {
  return [
    TITLES[kind],
    `Quando: ${describe(at)}`,
    previous && `Antes: ${describe(previous)}`,
    `Cliente: ${info.name}`,
    `Negócio: ${info.business}`,
    `Precisa de: ${info.need}`,
    `WhatsApp: wa.me/${phone}`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function runTool(call: ToolCall, conversationId: number): Promise<Outcome> {
  let args: Record<string, unknown>;
  try {
    args = (JSON.parse(call.function.arguments || '{}') ?? {}) as Record<string, unknown>;
  } catch {
    return refuse('argumentos inválidos');
  }
  const field = (key: string) => {
    const value = args[key];
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  };

  if (call.function.name === 'cancelar_reuniao') {
    const ok = await db.cancelMeeting(conversationId, (m, phone) => notice('cancelada', m, phone, m.startsAt));
    if (!ok) return refuse('não há reunião marcada');
    return { ok, result: { ok }, fallback: 'Sua reunião foi cancelada. Se quiser marcar de novo, é só me chamar.' };
  }
  if (call.function.name !== 'marcar_reuniao') return refuse('função desconhecida');

  const info = { name: field('nome'), business: field('negocio'), need: field('necessidade') };
  if (!info.name || !info.business || !info.need) return refuse('faltam nome, negócio ou necessidade; pergunte ao cliente');
  const slot = parseSlot(field('data'), field('hora'), new Date());
  if (!slot.ok) return refuse(slot.reason);

  const status = await db.bookMeeting(conversationId, slot.at, info, (kind, phone, previous) =>
    notice(kind, info, phone, slot.at, previous),
  );
  if (status === 'ocupado') return refuse('horário já ocupado; ofereça outro');
  const quando = describe(slot.at);
  return {
    ok: true,
    result: { ok: true, situacao: status, quando },
    fallback: `Reunião marcada para ${quando}! O Gustavo vai te ligar neste WhatsApp.`,
  };
}

export type Hooks = {
  onRetry: OnRetry;
  onTool: (name: string, ok: boolean) => void;
  isHuman: () => Promise<boolean>;
};

/** Gera a resposta, executando as funções pedidas. null = alguém da equipe assumiu. */
export async function answer(conversationId: number, chat: ChatMessage[], hooks: Hooks): Promise<string | null> {
  const meeting = await db.currentMeeting(conversationId);
  const messages: ChatMessage[] = [
    { role: 'system', content: buildPrompt(new Date(), await db.takenSlots(), meeting) },
    ...chat,
  ];
  let fallback: string | undefined;
  let corrected = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    let reply: AIMessage;
    try {
      reply = await askAI(messages, tools, hooks.onRetry);
    } catch (err) {
      // A reunião já mudou no banco: o cliente precisa saber, mesmo sem a IA.
      if (fallback) return fallback;
      throw err;
    }

    if (reply.tool_calls?.length) {
      if (await hooks.isHuman()) return null;
      messages.push(reply);
      for (const call of reply.tool_calls) {
        const outcome = await runTool(call, conversationId);
        fallback = outcome.fallback ?? fallback;
        hooks.onTool(call.function.name, outcome.ok);
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(outcome.result) });
      }
      continue;
    }

    const text = reply.content!.trim();
    if (!CLAIMS_BOOKING.test(text) || fallback || (await db.currentMeeting(conversationId))) return text;
    // Disse que marcou sem marcar: uma chance de corrigir, depois uma pergunta neutra.
    if (corrected) return 'Para eu marcar sua reunião com o Gustavo, qual dia e horário ficam melhores para você?';
    corrected = true;
    messages.push(reply, {
      role: 'user',
      content:
        '[sistema] Nenhuma reunião foi marcada. Se já tem nome, negócio, necessidade, dia e hora, use marcar_reuniao agora; senão, pergunte o que falta. Não diga que está marcada.',
    });
  }
  if (fallback) return fallback;
  throw new Error('IA não concluiu a resposta');
}
