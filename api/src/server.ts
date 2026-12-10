import Fastify from 'fastify';
import type { ChatMessage } from './ai.js';
import { answer } from './assistant.js';
import { config, isAllowed } from './config.js';
import * as db from './db.js';
import { findPhoneByLid, parseItem, sendText, type Incoming, type WebhookBody } from './evolution.js';
import { syncPending } from './gcal.js';
import { flushNotices, noticeIds } from './notices.js';
import { startPanel } from './panel.js';
import { dueReminders } from './reminders.js';

const MAX_AGE_MS = 120_000;
const TICK_MS = 60_000;

/** Uma resposta por vez por número, para manter a ordem da conversa. */
const queues = new Map<string, Promise<void>>();
/** Envios em andamento, para não confundir o eco do bot com uma pessoa respondendo. */
const sending = new Map<string, Promise<unknown>>();
/** Última mensagem do cliente já considerada numa resposta, por conversa. */
const answered = new Map<number, number>();

// Nunca logar o body do webhook: ele traz a apikey da Evolution e dados do cliente.
const app = Fastify({ logger: true, bodyLimit: 5 * 1024 * 1024 });
const mask = (number: string) => `***${number.slice(-4)}`;

function logError(number: string | null, err: unknown, msg: string): void {
  const e = err as { name?: string; code?: string; message?: string } | null;
  // Erros do banco podem trazer os dados da consulta: deles, só nome e código vão para o log.
  const own = ['Error', 'TypeError', 'TimeoutError'].includes(e?.name ?? '');
  const reason = own ? (e?.message ?? '').slice(0, 120) : `${e?.name ?? 'erro'} ${e?.code ?? ''}`.trim();
  app.log.error({ to: number && mask(number), reason }, msg);
}

/** Erro do Google Agenda: o mesmo motivo vai ao log no máximo a cada 10 minutos. */
const calendarErrors = new Map<string, number>();
function calendarError(err: unknown): void {
  const e = err as { name?: string; message?: string } | null;
  const reason = (e?.message ?? e?.name ?? 'erro').slice(0, 120);
  if (Date.now() - (calendarErrors.get(reason) ?? 0) < 10 * 60_000) return;
  calendarErrors.set(reason, Date.now());
  app.log.error({ reason }, 'falha no Google Agenda (a conversa segue sem ele)');
}

/** Monta o histórico deixando por último o que o cliente disse e ainda não foi respondido. */
async function buildChat(conversationId: number): Promise<{ chat: ChatMessage[]; lastId: number } | null> {
  const rows = await db.getHistory(conversationId);
  const lastHuman = rows.findLast((r) => r.author === 'HUMAN')?.id ?? 0;
  const lastAI = rows.findLast((r) => r.author === 'AI')?.id ?? 0;
  const base = Math.max(answered.get(conversationId) ?? lastAI, lastHuman);
  const isPending = (r: (typeof rows)[number]) => r.author === 'CUSTOMER' && r.id > base;
  const pending = rows.filter(isPending);
  if (!pending.length) return null;
  const ordered = [...rows.filter((r) => !isPending(r)), ...pending];
  return {
    // Para a IA, o que a equipe escreveu também é "assistant".
    chat: ordered.map((r) => ({ role: r.author === 'CUSTOMER' ? 'user' : 'assistant', content: r.text })),
    lastId: pending.at(-1)!.id,
  };
}

function sendNotices(): void {
  flushNotices()
    .then((sent) => sent && app.log.info({ sent }, 'aviso de reunião enviado'))
    .catch((err: unknown) => logError(null, err, 'falha ao avisar reunião'));
}

/** Envia e grava como mensagem da IA; o eco que chega no webhook é reconhecido pelo id. */
async function sendAsAI(number: string, conversationId: number, text: string): Promise<void> {
  const send = sendText(number, text).then((waId) =>
    db.saveMessage(conversationId, { waId, author: 'AI', text, sentAt: new Date() }),
  );
  sending.set(number, send);
  try {
    await send;
  } finally {
    sending.delete(number);
  }
}

async function reply(number: string, conversationId: number): Promise<void> {
  if (await db.isHumanMode(conversationId)) {
    app.log.info({ to: mask(number) }, 'modo humano: IA em silêncio');
    return;
  }
  const pending = await buildChat(conversationId);
  // Várias mensagens seguidas: a resposta anterior já cobriu esta.
  if (!pending) return;

  const startedAt = Date.now();
  let text: string | null;
  try {
    text = await answer(conversationId, pending.chat, {
      onRetry: (info) => app.log.warn({ to: mask(number), ...info }, 'IA falhou, nova tentativa'),
      onTool: (tool, ok) => app.log.info({ to: mask(number), tool, ok }, 'função executada'),
      isHuman: () => db.isHumanMode(conversationId),
      onCalendarError: calendarError,
    });
  } finally {
    // Mesmo se a resposta falhar, uma reunião já gravada precisa ser avisada.
    sendNotices();
  }
  const aiMs = Date.now() - startedAt;

  // Alguém pode ter assumido enquanto a IA pensava.
  if (text === null || (await db.isHumanMode(conversationId))) {
    app.log.info({ to: mask(number) }, 'modo humano: resposta descartada');
    return;
  }
  await sendAsAI(number, conversationId, text);
  answered.set(conversationId, pending.lastId);
  app.log.info({ to: mask(number), aiMs, chars: text.length }, 'resposta enviada');
}

function enqueue(number: string, task: () => Promise<void>, failure = 'falha ao responder'): void {
  const next = (queues.get(number) ?? Promise.resolve())
    .then(task)
    .catch((err: unknown) => logError(number, err, failure));
  queues.set(number, next);
  void next.then(() => {
    if (queues.get(number) === next) queues.delete(number);
  });
}

/** Mensagem que saiu do nosso número sem ser o bot: uma pessoa da equipe assumiu. */
async function handleTeam(number: string, msg: Incoming, sentAt: Date): Promise<void> {
  await sending.get(number)?.catch(() => {});
  if (noticeIds.has(msg.id)) return;
  const conversationId = await db.getConversation(number);
  const command = msg.text.toLowerCase();

  if (msg.isText && (command === '#ia' || command === '#humano')) {
    // Comando antigo, reentregue numa reconexão, não pode mudar o estado atual.
    if (Date.now() - sentAt.getTime() > MAX_AGE_MS) return;
    await (command === '#ia' ? db.resumeAI(conversationId) : db.pauseForever(conversationId));
    app.log.info({ to: mask(number), command }, 'comando da equipe');
    return;
  }
  // Se já está gravada, é eco do bot ou reenvio do webhook.
  const isNew = await db.saveMessage(conversationId, { waId: msg.id, author: 'HUMAN', text: msg.text, sentAt });
  if (!isNew) return;
  await db.pauseUntil(conversationId, new Date(sentAt.getTime() + config.humanPauseMs));
  app.log.info({ to: mask(number) }, 'modo humano ativado');
}

async function handleCustomer(number: string, msg: Incoming, sentAt: Date): Promise<void> {
  const conversationId = await db.getConversation(number, msg.name);
  const isNew = await db.saveMessage(conversationId, { waId: msg.id, author: 'CUSTOMER', text: msg.text, sentAt });
  if (!isNew) return;
  app.log.info({ from: mask(number), chars: msg.text.length }, 'mensagem recebida');
  // Mensagens acumuladas enquanto o serviço esteve fora entram no histórico, sem resposta.
  // Mídia segue para a IA como rótulo ("[áudio]"): o prompt diz para pedir que o cliente escreva.
  if (Date.now() - sentAt.getTime() > MAX_AGE_MS) return;
  enqueue(number, () => reply(number, conversationId));
}

async function handle(msg: Incoming): Promise<void> {
  const number = msg.number ?? (await findPhoneByLid(msg.jid));
  if (!number) {
    app.log.warn({ fromMe: msg.fromMe, reason: 'lid-sem-telefone' }, 'ignorada');
    return;
  }
  // Fora da lista, nada é gravado.
  if (!isAllowed(number)) {
    app.log.info({ from: mask(number), reason: 'fora-da-lista' }, 'ignorada');
    return;
  }
  const sentAt = msg.timestamp ? new Date(msg.timestamp * 1000) : new Date(0);
  await (msg.fromMe ? handleTeam(number, msg, sentAt) : handleCustomer(number, msg, sentAt));
}

app.get('/health', async (_req, res) => {
  try {
    await db.pingDb();
    return { ok: true };
  } catch {
    return res.code(503).send({ ok: false });
  }
});

app.post<{ Body: WebhookBody | null }>('/webhook', async (req) => {
  const body = req.body;
  const event = body?.event?.toLowerCase().replace(/_/g, '.');
  if (event !== 'messages.upsert' || body?.instance !== config.evolutionInstance || !body.data) {
    return { ignored: true };
  }
  for (const item of Array.isArray(body.data) ? body.data : [body.data]) {
    const parsed = parseItem(item);
    if (!parsed.ok) {
      app.log.info({ reason: parsed.reason }, 'ignorada');
      continue;
    }
    try {
      await handle(parsed.msg);
    } catch (err) {
      // Sem gravar não dá para responder com segurança: o erro 500 faz a Evolution tentar de novo.
      logError(parsed.msg.number, err, 'falha ao processar');
      throw Object.assign(new Error('falha ao processar'), { statusCode: 500 });
    }
  }
  // Responde já: a IA roda em segundo plano e não segura o webhook.
  return { ok: true };
});

/** Lembrete ao cliente antes da reunião, na mesma fila das respostas para não embaralhar a conversa. */
let remindersRunning = false;
async function sendReminders(): Promise<void> {
  if (remindersRunning) return;
  remindersRunning = true;
  try {
    const { leads, owner } = await dueReminders();
    if (owner) sendNotices();
    for (const r of leads) {
      enqueue(
        r.number,
        async () => {
          try {
            await sendAsAI(r.number, r.conversationId, r.text);
            app.log.info({ to: mask(r.number) }, 'lembrete de reunião enviado');
          } catch (err) {
            await db.releaseReminder(r.meetingId);
            throw err;
          }
        },
        'falha ao enviar lembrete',
      );
    }
  } catch (err) {
    logError(null, err, 'falha ao buscar lembretes');
  } finally {
    remindersRunning = false;
  }
}

/** Leva para o Google Agenda o que ainda não foi (marcações, remarcações, cancelamentos). */
let calendarRunning = false;
async function syncCalendar(): Promise<void> {
  if (calendarRunning) return;
  calendarRunning = true;
  try {
    const synced = await syncPending(calendarError);
    if (synced) app.log.info({ synced }, 'agenda atualizada');
  } catch (err) {
    calendarError(err);
  } finally {
    calendarRunning = false;
  }
}

function tick(): void {
  // Reenvia avisos que falharam, inclusive depois de um reinício.
  sendNotices();
  // Agenda antes dos lembretes: um link do Meet criado agora já vai no lembrete.
  void syncCalendar().then(sendReminders);
}

const timer = setInterval(tick, TICK_MS);
const stopPanel = config.panelSessionSecret ? await startPanel(app.log) : null;
app.addHook('onClose', async () => {
  clearInterval(timer);
  await stopPanel?.();
  return db.closeDb();
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void app.close());

await app.listen({ host: '0.0.0.0', port: config.port });
tick();
