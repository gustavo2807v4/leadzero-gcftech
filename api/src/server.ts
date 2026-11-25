import Fastify from 'fastify';
import { config, isAllowed } from './config.js';
import { parseItem, sendText, type WebhookBody } from './evolution.js';
import { askAI, type ChatMessage } from './groq.js';
import { SYSTEM_PROMPT } from './prompt.js';

const MAX_HISTORY = 20;
const MAX_AGE_SECONDS = 120;
const MAX_SEEN = 1000;

// TEMPORÁRIO: histórico em memória até entrar o Postgres/Prisma.
// Some a cada reinício, inclusive nos hot reloads do tsx watch.
const histories = new Map<string, ChatMessage[]>();
const queues = new Map<string, Promise<void>>();
const seen = new Set<string>();

// Nunca logar o body do webhook: ele traz a apikey da Evolution e dados do cliente.
const app = Fastify({ logger: true, bodyLimit: 5 * 1024 * 1024 });
const mask = (number: string) => `***${number.slice(-4)}`;

async function reply(number: string, text: string): Promise<void> {
  const history = histories.get(number) ?? [];
  const user: ChatMessage = { role: 'user', content: text };
  const startedAt = Date.now();
  const answer = await askAI([{ role: 'system', content: SYSTEM_PROMPT }, ...history, user]);
  const aiMs = Date.now() - startedAt;
  await sendText(number, answer);
  const assistant: ChatMessage = { role: 'assistant', content: answer };
  histories.set(number, [...history, user, assistant].slice(-MAX_HISTORY));
  app.log.info({ to: mask(number), aiMs, chars: answer.length }, 'resposta enviada');
}

/** Uma mensagem por vez por número, para manter a ordem da conversa. */
function enqueue(number: string, text: string): void {
  const next = (queues.get(number) ?? Promise.resolve())
    .then(() => reply(number, text))
    .catch((err: unknown) => {
      app.log.error({ to: mask(number), reason: err instanceof Error ? err.message : String(err) }, 'falha ao responder');
    });
  queues.set(number, next);
  void next.then(() => {
    if (queues.get(number) === next) queues.delete(number);
  });
}

app.get('/health', async () => ({ ok: true }));

app.post<{ Body: WebhookBody | null }>('/webhook', async (req) => {
  const body = req.body;
  const event = body?.event?.toLowerCase().replace(/_/g, '.');
  if (event !== 'messages.upsert' || body?.instance !== config.evolutionInstance || !body.data) {
    return { ignored: true };
  }

  for (const item of Array.isArray(body.data) ? body.data : [body.data]) {
    const msg = parseItem(item);
    if (!msg.ok) {
      app.log.info({ reason: msg.reason }, 'ignorada');
      continue;
    }
    const from = mask(msg.number);
    if (!isAllowed(msg.number)) {
      app.log.info({ from, reason: 'fora-da-lista' }, 'ignorada');
      continue;
    }
    // Não responder mensagens acumuladas enquanto o serviço esteve fora.
    if (Date.now() / 1000 - msg.timestamp > MAX_AGE_SECONDS) {
      app.log.info({ from, reason: 'antiga' }, 'ignorada');
      continue;
    }
    // A Evolution pode repetir o webhook quando acha que falhou.
    if (seen.has(msg.id)) {
      app.log.info({ from, reason: 'duplicada' }, 'ignorada');
      continue;
    }
    seen.add(msg.id);
    if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value!);

    app.log.info({ from, chars: msg.text.length }, 'mensagem recebida');
    enqueue(msg.number, msg.text);
  }
  // Responde já: a IA roda em segundo plano e não segura o webhook.
  return { ok: true };
});

await app.listen({ host: '0.0.0.0', port: config.port });
