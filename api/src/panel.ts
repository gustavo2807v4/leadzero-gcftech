import Fastify from 'fastify';
import { config } from './config.js';
import * as db from './db.js';
import { checkSession, createSession, LoginLimiter, SESSION_DAYS, verifyPassword } from './panel-auth.js';
import { buildDataset } from './panel-data.js';

const COOKIE = 'lz_session';
const limiter = new LoginLimiter();

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

/**
 * API do painel, numa porta separada do webhook: só a rede interna alcança, e o nginx do
 * painel é o único que encaminha para cá. Nunca loga corpo de requisição (tem a senha).
 */
export async function startPanel(log: { info: (o: object, m: string) => void }): Promise<() => Promise<void>> {
  const secret = config.panelSessionSecret!;
  const app = Fastify({ logger: false, bodyLimit: 4096, trustProxy: false });

  // O IP real vem do Caddy, que sobrescreve o X-Forwarded-For de quem acessa; o nginx acrescenta o dele.
  const ipOf = (h: string | string[] | undefined) => String(h ?? '').split(',')[0]!.trim() || 'sem-ip';

  app.addHook('onSend', async (_req, res) => {
    res.header('cache-control', 'no-store');
  });

  const authed = async (req: { headers: Record<string, string | string[] | undefined> }) => {
    const hash = await db.panelPasswordHash();
    return !!hash && checkSession(readCookie(req.headers.cookie as string | undefined, COOKIE), secret, hash);
  };

  app.post<{ Body: { password?: unknown } | null }>('/api/login', async (req, res) => {
    const ip = ipOf(req.headers['x-forwarded-for']);
    if (limiter.blocked(ip)) return res.code(429).send({ ok: false, error: 'Muitas tentativas. Espere 15 minutos.' });
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const hash = await db.panelPasswordHash();
    if (!hash || !password || password.length > 200 || !(await verifyPassword(password, hash))) {
      limiter.fail(ip);
      log.info({ ip: ip.replace(/\.\d+$/, '.x') }, 'painel: senha errada');
      return res.code(401).send({ ok: false, error: 'Senha incorreta.' });
    }
    limiter.success(ip);
    log.info({}, 'painel: login');
    return res.header('set-cookie', cookie(createSession(secret, hash), SESSION_DAYS * 86_400)).send({ ok: true });
  });

  app.post('/api/logout', async (_req, res) => res.header('set-cookie', cookie('', 0)).send({ ok: true }));

  app.get('/api/session', async (req) => ({ ok: await authed(req) }));

  app.get('/api/data', async (req, res) => {
    if (!(await authed(req))) return res.code(401).send({ ok: false });
    return buildDataset(await db.panelRows(), new Date(), config.internalNumbers);
  });

  // Mesmo efeito de #humano (12h, como uma resposta da equipe) e #ia na conversa.
  app.post<{ Params: { id: string }; Body: { human?: unknown } | null }>('/api/conversations/:id/human', async (req, res) => {
    if (!(await authed(req))) return res.code(401).send({ ok: false });
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || typeof req.body?.human !== 'boolean' || !(await db.conversationExists(id))) {
      return res.code(400).send({ ok: false });
    }
    if (req.body.human) await db.pauseUntil(id, new Date(Date.now() + config.humanPauseMs));
    else await db.resumeAI(id);
    log.info({ human: req.body.human }, 'painel: modo da conversa alterado');
    return { ok: true };
  });

  await app.listen({ host: '0.0.0.0', port: config.panelPort });
  log.info({ port: config.panelPort }, 'painel: API no ar');
  return () => app.close();
}
