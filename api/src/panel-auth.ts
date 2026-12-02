import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** scrypt com custo alto: cada tentativa de senha custa ~100 ms e 64 MB. */
const N = 65_536;
const R = 8;
const P = 1;
const KEY_LEN = 32;
const MAXMEM = 128 * 1024 * 1024;

function derive(password: string, salt: Buffer, n = N, r = R, p = P): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFC'), salt, KEY_LEN, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** "scrypt$N$r$p$sal$hash", tudo em base64url. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await derive(password, Buffer.from(salt, 'base64url'), Number(n), Number(r), Number(p));
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export const SESSION_DAYS = 7;

/**
 * Sessão sem estado: "validade.assinatura". A chave junta o segredo do servidor e o hash da senha,
 * então trocar a senha derruba todas as sessões abertas.
 */
function sign(payload: string, secret: string, passwordHash: string): string {
  return createHmac('sha256', `${secret}\n${passwordHash}`).update(payload).digest('base64url');
}

export function createSession(secret: string, passwordHash: string, now = Date.now()): string {
  const exp = String(now + SESSION_DAYS * 86_400_000);
  return `${exp}.${sign(exp, secret, passwordHash)}`;
}

export function checkSession(token: string | undefined, secret: string, passwordHash: string, now = Date.now()): boolean {
  const [exp, mac] = (token ?? '').split('.');
  if (!exp || !mac || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  const expected = Buffer.from(sign(exp, secret, passwordHash));
  const given = Buffer.from(mac);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Limite de tentativas erradas: por IP e no total (caso o IP seja forjado). */
export class LoginLimiter {
  private fails = new Map<string, number[]>();
  private all: number[] = [];

  constructor(
    private perIp = 5,
    private total = 30,
    private windowMs = 15 * 60_000,
  ) {}

  private recent(list: number[], now: number) {
    return list.filter((t) => now - t < this.windowMs);
  }

  blocked(ip: string, now = Date.now()): boolean {
    this.all = this.recent(this.all, now);
    return this.recent(this.fails.get(ip) ?? [], now).length >= this.perIp || this.all.length >= this.total;
  }

  fail(ip: string, now = Date.now()): void {
    this.fails.set(ip, [...this.recent(this.fails.get(ip) ?? [], now), now]);
    this.all.push(now);
    if (this.fails.size > 10_000) this.fails.clear();
  }

  success(ip: string): void {
    this.fails.delete(ip);
  }
}
