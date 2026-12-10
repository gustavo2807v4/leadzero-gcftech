import { describe, parseSlot, plain, slotWasDiscussed } from './agenda.js';
import { askAI, type AIMessage, type ChatMessage, type OnRetry, type Tool, type ToolCall } from './ai.js';
import { config } from './config.js';
import * as db from './db.js';
import { calendarBlockedSlots, forgetBusy, isCalendarBusy, syncMeeting } from './gcal.js';
import { extractProfile, PROFILE, profileText, type Profile } from './profile.js';
import { buildPrompt } from './prompt.js';

const MAX_STEPS = 5;
const str = { type: 'string' };
const opt = (description: string) => ({ ...str, description: `${description}. Só se o cliente disse.` });

const profileProps = Object.fromEntries(PROFILE.map(([key, label]) => [key, opt(label)]));

const tools: Tool[] = [
  {
    type: 'function',
    function: {
      name: 'marcar_reuniao',
      description: 'Marca a reunião do cliente com o Gustavo, ou muda horário ou formato se já houver uma.',
      parameters: {
        type: 'object',
        properties: {
          data: { ...str, description: 'AAAA-MM-DD' },
          hora: { ...str, description: 'HH:MM, 24 horas' },
          nome: { ...str, description: 'Nome do cliente' },
          negocio: { ...str, description: 'Nome ou tipo do negócio' },
          necessidade: { ...str, description: 'O que o cliente precisa, em uma frase' },
          formato: { ...str, enum: ['whatsapp', 'meet'], description: 'whatsapp = ligação no WhatsApp; meet = vídeo no Google Meet' },
          ...profileProps,
        },
        required: ['data', 'hora', 'nome', 'negocio', 'necessidade', 'formato'],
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
  {
    type: 'function',
    function: {
      name: 'encaminhar_gustavo',
      description:
        'Manda um recado ao Gustavo sobre este cliente: pedido para falar com ele, dúvida que você não sabe responder, reclamação, situação delicada, negociação ou pedido além da sua autorização. Não marca reunião.',
      parameters: {
        type: 'object',
        properties: {
          motivo: { ...str, enum: ['pedido_de_contato', 'duvida', 'reclamacao', 'negociacao', 'outro'] },
          resumo: { ...str, description: 'O que o cliente quer ou perguntou, em uma ou duas frases' },
          nome: opt('Nome do cliente'),
          negocio: opt('Nome ou tipo do negócio'),
          ...profileProps,
        },
        required: ['motivo', 'resumo'],
      },
    },
  },
];

/** Promete ação do Gustavo fora de uma reunião marcada, o que ninguém garante. */
const PROMISES = /(em breve|agora mesmo|imediatamente|hoje mesmo|com urg[êe]ncia|o mais r[áa]pido|assim que (puder|poss[íi]vel)|quando (puder|poss[íi]vel)|(vai|ir[áa]|v[ãa]o|pedir para|pedir pra|pe[çc]o para|pe[çc]o pra)\s+(ele\s+|o gustavo\s+)?(te\s+|lhe\s+)?(entrar? em contato|ligar|retornar|chamar|mandar (uma )?mensagem|responder)|entra(r[áa])? em contato)/i;

/** Diz que repassou algo ao Gustavo. Só vale se encaminhar_gustavo rodou nesta resposta. */
const CLAIMS_FORWARD = /\b(registrei|anotei|encaminhei|repassei|avisei|passei (para|pro|pra) o gustavo|deixei (\S+\s+){0,2}(registrad|anotad)|j[áa] (est[áa] |foi )?(registrad|encaminhad|anotad|repassad))/i;

/** Afirma que há reunião marcada. Usado para barrar confirmação sem reunião de verdade. */
const CLAIMS_BOOKING = /(está|esta|ficou|foi|fica|deixei|já)\s+(\S+\s+){0,2}(marcad|agendad|confirmad|remarcad)/i;

/** Link de reunião no texto da IA: só pode ser o que o Google Agenda criou. */
const MEET_URL = /https?:\/\/meet\.google\.com\/[\w-]+|meet\.google\.com\/[\w-]+/gi;

type Issue = 'reuniao' | 'recado' | 'promessa' | 'longa' | 'link';
const MAX_CORRECTIONS = 2;
const CORRECTIONS: Record<Issue, string> = {
  reuniao:
    '[sistema] Nenhuma reunião foi marcada. Se já tem nome, negócio, necessidade, formato, dia e hora, use marcar_reuniao agora; senão, pergunte o que falta. Não diga que está marcada.',
  recado:
    '[sistema] Você disse que registrou ou encaminhou algo ao Gustavo, mas não usou encaminhar_gustavo. Se o caso pede, use a função agora; senão, não diga que registrou.',
  promessa:
    '[sistema] Reescreva sem prometer que o Gustavo vai entrar em contato, ligar, mandar mensagem ou responder, nem falar em prazo ou urgência. Se você usou encaminhar_gustavo, diga só que ficou registrado para ele ver; e ofereça marcar uma conversa.',
  link:
    '[sistema] Esse link do Google Meet não existe. Reescreva sem link nenhum, ou com o link exatamente como veio no resultado de marcar_reuniao.',
  longa:
    '[sistema] Mensagem longa demais para WhatsApp. Reescreva com no máximo 3 frases curtas e uma única pergunta, mantendo só o passo atual da conversa.',
};

/** Mais de uma pergunta, mais de 4 frases ou texto grande: não é mensagem de WhatsApp. */
function isTooLong(text: string): boolean {
  const questions = (text.match(/\?/g) ?? []).length;
  const sentences = text.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim().length > 2).length;
  return questions > 1 || sentences > 4 || text.length > 480;
}

type Outcome = { ok: boolean; result: object; fallback?: string; meetLink?: string };
const refuse = (motivo: string): Outcome => ({ ok: false, result: { ok: false, motivo } });

const TITLES: Record<db.NoticeKind, string> = {
  nova: '📅 Nova reunião',
  alterada: '🔁 Reunião alterada',
  cancelada: '❌ Reunião cancelada',
};
/** Formato no aviso para o Gustavo; com a agenda ligada, o link do Meet vai sozinho ao cliente. */
export function formatNotice(format: db.MeetingInfo['format'], meetLink?: string | null): string {
  if (format === 'WHATSAPP') return 'Ligação no WhatsApp da GCF Tech';
  if (meetLink) return `Google Meet: ${meetLink} (o cliente já recebeu o link)`;
  return config.google ? 'Google Meet (o link está no evento da sua agenda e vai ao cliente)' : 'Google Meet (envie o link ao cliente antes)';
}
/** Espera máxima pelo link do Meet antes de confirmar ao cliente. */
const MEET_LINK_WAIT_MS = 12_000;
const FORMAT_SHORT = { WHATSAPP: 'ligação no WhatsApp', MEET: 'Google Meet' } as const;
const REASONS: Record<string, string> = {
  pedido_de_contato: '🙋 Cliente quer falar com você',
  duvida: '❓ Dúvida para você responder',
  reclamacao: '⚠️ Reclamação',
  negociacao: '🤝 Negociação / pedido especial',
  outro: '📌 Recado do atendimento',
};

function meetingNotice(
  kind: db.NoticeKind,
  m: db.MeetingInfo & { summary: string | null },
  phone: string,
  at: Date,
  previous?: { startsAt: Date; format: db.MeetingInfo['format'] },
): string {
  return [
    TITLES[kind],
    `Quando: ${describe(at)}`,
    `Formato: ${formatNotice(m.format)}`,
    previous && `Antes: ${describe(previous.startsAt)}, ${FORMAT_SHORT[previous.format]}`,
    `Cliente: ${m.name}`,
    `Negócio: ${m.business}`,
    `Precisa de: ${m.need}`,
    // No cancelamento basta saber quem cancelou.
    kind !== 'cancelada' && m.summary,
    `WhatsApp: wa.me/${phone}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export type ToolHooks = { onCalendarError: (err: unknown) => void };

/** Sincroniza com o Google Agenda e devolve o link do Meet, sem segurar a resposta além do limite. */
async function syncAndLink(conversationId: number, hooks: ToolHooks): Promise<string | null> {
  const meeting = await db.currentMeeting(conversationId);
  if (!meeting || !config.google) return null;
  const sync = syncMeeting(meeting.id).then(
    () => db.meetLinkOf(meeting.id),
    (err: unknown) => {
      hooks.onCalendarError(err);
      return null;
    },
  );
  void sync.then(forgetBusy);
  if (meeting.format !== 'MEET') return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), MEET_LINK_WAIT_MS).unref());
  return Promise.race([sync, timeout]);
}

async function runTool(call: ToolCall, conversationId: number, chat: ChatMessage[], hooks: ToolHooks): Promise<Outcome> {
  let args: Record<string, unknown>;
  try {
    args = (JSON.parse(call.function.arguments || '{}') ?? {}) as Record<string, unknown>;
  } catch {
    return refuse('argumentos inválidos');
  }
  const field = (key: string, max = 200) => {
    const value = args[key];
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  };
  const fromTool: Profile = Object.fromEntries(PROFILE.map(([key]) => [key, field(key)]).filter(([, v]) => v));
  // A ficha completa vem de uma leitura separada da conversa: na função a IA costuma mandar quase nada.
  const fullSummary = async () => profileText(fromTool, await extractProfile(chat));

  if (call.function.name === 'encaminhar_gustavo') {
    const motivo = field('motivo');
    const resumo = field('resumo', 500);
    if (!(motivo in REASONS) || !resumo) return refuse('informe motivo e resumo');
    // O que a IA não repassou, mas já está na reunião do cliente, vai no aviso do mesmo jeito.
    const meeting = await db.currentMeeting(conversationId);
    const nome = field('nome') || meeting?.name;
    const negocio = field('negocio') || meeting?.business;
    const summary = meeting?.summary ?? (await fullSummary());
    const created = await db.addNotice(conversationId, `recado:${motivo}`, (phone) =>
      [
        REASONS[motivo],
        resumo,
        nome && `Cliente: ${nome}`,
        negocio && `Negócio: ${negocio}`,
        meeting?.slot && `Reunião marcada: ${describe(meeting.slot)}`,
        summary,
        `WhatsApp: wa.me/${phone}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
    return {
      ok: true,
      result: { ok: true, ja_registrado_antes: !created, avise_o_cliente: 'Deixei registrado para o Gustavo, ele vai ver.' },
    };
  }

  if (call.function.name === 'cancelar_reuniao') {
    const before = await db.currentMeeting(conversationId);
    const ok = await db.cancelMeeting(conversationId, (m, phone) => meetingNotice('cancelada', m, phone, m.startsAt));
    if (!ok) return refuse('não há reunião marcada');
    // Apaga o evento da agenda em segundo plano; se falhar, a rodada periódica tenta de novo.
    if (before && config.google) syncMeeting(before.id).then(forgetBusy, hooks.onCalendarError);
    return { ok, result: { ok }, fallback: 'Sua reunião foi cancelada. Se quiser marcar de novo, é só me chamar.' };
  }
  if (call.function.name !== 'marcar_reuniao') return refuse('função desconhecida');

  const format = ({ whatsapp: 'WHATSAPP', meet: 'MEET' } as const)[field('formato').toLowerCase() as 'whatsapp' | 'meet'];
  const name = field('nome');
  const business = field('negocio');
  const need = field('necessidade');
  if (!name || !business || !need) return refuse('faltam nome, negócio ou necessidade; pergunte ao cliente');
  if (!format) return refuse('falta o formato; pergunte se prefere ligação no WhatsApp ou Google Meet');
  const slot = parseSlot(field('data'), field('hora'), new Date());
  if (!slot.ok) return refuse(slot.reason);
  const current = await db.currentMeeting(conversationId);
  const texts = (from: ChatMessage[]) => from.map((m) => (typeof m.content === 'string' ? m.content : ''));
  // Mesmo horário da reunião atual (só muda o formato): já foi escolhido pelo cliente antes.
  const sameSlot = !!current?.slot && +current.slot === +slot.at;
  if (!sameSlot && !slotWasDiscussed(texts(chat.slice(-6)), field('data'), field('hora'), new Date())) {
    return refuse('o cliente não escolheu este dia e horário; ofereça dois horários livres e espere ele escolher');
  }
  // O nome precisa ter vindo do cliente (ou da reunião que ele já tem), não ser inventado.
  const first = plain(name).split(/[^a-z]+/).find((w) => w.length > 1);
  const known = current && plain(current.name) === plain(name);
  const customerWords = plain(texts(chat.filter((m) => m.role === 'user')).join('\n')).split(/[^a-z]+/);
  if (!known && (!first || !customerWords.includes(first))) {
    return refuse('o cliente não disse o nome; pergunte como ele se chama');
  }

  // Compromisso pessoal do Gustavo no Google Agenda.
  if (!sameSlot && (await isCalendarBusy(slot.at, hooks.onCalendarError))) {
    forgetBusy();
    return refuse('horário já ocupado; ofereça outro');
  }

  // Ao remarcar, negócio, necessidade e resumo continuam os da reunião: a IA tende a reescrevê-los mais vagos.
  const info = current
    ? { name, business: current.business, need: current.need, format, summary: current.summary ?? (await fullSummary()) }
    : { name, business, need, format, summary: await fullSummary() };
  const status = await db.bookMeeting(conversationId, slot.at, info, (kind, phone, previous) =>
    meetingNotice(kind, info, phone, slot.at, previous),
  );
  if (status === 'ocupado') return refuse('horário já ocupado; ofereça outro');
  const link = status === 'mesma' ? await db.currentMeeting(conversationId).then((m) => m?.meetLink ?? null) : await syncAndLink(conversationId, hooks);
  const quando = describe(slot.at);
  const comoSera =
    format === 'WHATSAPP'
      ? 'O Gustavo vai te ligar aqui pelo WhatsApp, deste mesmo número.'
      : link
        ? `O link do Google Meet é ${link} e ele vai de novo no lembrete, antes da reunião.`
        : config.google
          ? 'O link do Google Meet chega aqui pelo WhatsApp antes da reunião.'
          : 'O Gustavo vai te mandar o link do Google Meet aqui pelo WhatsApp antes da reunião.';
  return {
    ok: true,
    result: {
      ok: true,
      situacao: status,
      quando,
      formato: field('formato').toLowerCase(),
      avise_o_cliente: comoSera,
      ...(link && { link_do_meet: link }),
    },
    fallback: `Reunião marcada para ${quando}! ${comoSera}`,
    ...(link && { meetLink: link }),
  };
}

export type Hooks = ToolHooks & {
  onRetry: OnRetry;
  onTool: (name: string, ok: boolean) => void;
  isHuman: () => Promise<boolean>;
};

/** Gera a resposta, executando as funções pedidas. null = alguém da equipe assumiu. */
export async function answer(conversationId: number, chat: ChatMessage[], hooks: Hooks): Promise<string | null> {
  const meeting = await db.currentMeeting(conversationId);
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: buildPrompt(new Date(), [...(await db.takenSlots()), ...(await calendarBlockedSlots(new Date(), hooks.onCalendarError))], meeting),
    },
    ...chat,
  ];
  let fallback: string | undefined;
  let meetLink: string | undefined;
  let forwarded = false;
  let corrections = 0;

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
        const outcome = await runTool(call, conversationId, chat, hooks);
        fallback = outcome.fallback ?? fallback;
        meetLink = outcome.meetLink ?? meetLink;
        if (call.function.name === 'encaminhar_gustavo' && outcome.ok) forwarded = true;
        hooks.onTool(call.function.name, outcome.ok);
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(outcome.result) });
      }
      continue;
    }

    const text = reply.content!.trim();
    // Com reunião marcada de verdade, o Gustavo vai ligar mesmo: aí a frase não é promessa falsa.
    const current = await db.currentMeeting(conversationId);
    const hasMeeting = !!fallback || !!current;
    const knownLinks = [meetLink, current?.meetLink].filter(Boolean).map((l) => l!.replace(/^https?:\/\//, '').toLowerCase());
    const badLink = (text.match(MEET_URL) ?? []).some((l) => !knownLinks.includes(l.replace(/^https?:\/\//, '').toLowerCase()));
    const issue: Issue | null =
      badLink
        ? 'link'
        : CLAIMS_BOOKING.test(text) && !hasMeeting
        ? 'reuniao'
        : CLAIMS_FORWARD.test(text) && !forwarded && !hasMeeting
          ? 'recado'
          : PROMISES.test(text) && !hasMeeting
          ? 'promessa'
          : isTooLong(text)
            ? 'longa'
            : null;
    // O link real tem de chegar ao cliente, mesmo que a IA o tenha deixado de fora.
    const withLink = (t: string) => (meetLink && !t.includes(meetLink) ? `${t}\n\nLink do Google Meet: ${meetLink}` : t);
    if (!issue) return withLink(text);
    if (corrections >= MAX_CORRECTIONS) {
      // Texto longo ainda serve; mentira não: vai uma frase neutra.
      if (issue === 'longa') return withLink(text);
      // Link inventado nunca sai: vai a confirmação pronta (que já tem o link certo) ou o texto sem ele.
      if (issue === 'link') return fallback ?? withLink(text.replace(MEET_URL, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim());
      if (issue === 'reuniao') return 'Para eu marcar sua conversa com o Gustavo, qual dia e horário ficam melhores para você?';
      if (issue === 'recado') return 'Quer que eu deixe isso registrado para o Gustavo?';
      return forwarded
        ? 'Deixei registrado para o Gustavo, ele vai ver. Se quiser, também posso marcar uma conversa com ele.'
        : 'Se quiser, posso marcar uma conversa rápida com o Gustavo. Que dia fica melhor para você?';
    }
    corrections++;
    messages.push(reply, { role: 'user', content: CORRECTIONS[issue] });
  }
  if (fallback) return fallback;
  throw new Error('IA não concluiu a resposta');
}
