import type { Dataset } from './types';

/** Dados reais, pela API do painel (mesmo domínio, cookie de sessão HttpOnly). */

export class Unauthorized extends Error {}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const revive = (_k: string, v: unknown) => (typeof v === 'string' && ISO.test(v) ? new Date(v) : v);

async function call(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`/api/${path}`, { credentials: 'same-origin', ...init });
  if (res.status === 401 && path !== 'login') throw new Unauthorized();
  return res;
}

const post = (path: string, body: unknown) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function hasSession(): Promise<boolean> {
  const res = await call('session');
  return res.ok && ((await res.json()) as { ok: boolean }).ok;
}

/** Devolve null se entrou; senão, a mensagem de erro para mostrar. */
export async function login(password: string): Promise<string | null> {
  try {
    const res = await post('login', { password });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? 'Não foi possível entrar.';
  } catch {
    return 'Sem conexão com o servidor.';
  }
}

export async function logout(): Promise<void> {
  await post('logout', {}).catch(() => {});
}

export async function loadData(): Promise<Dataset> {
  const res = await call('data');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return JSON.parse(await res.text(), revive) as Dataset;
}

export async function setHuman(conversationId: string, human: boolean): Promise<void> {
  const res = await post(`conversations/${conversationId}/human`, { human });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
