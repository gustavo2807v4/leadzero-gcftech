import { config } from './config.js';

type Key = { id?: string; fromMe?: boolean; remoteJid?: string; remoteJidAlt?: string };
type UpsertItem = {
  key?: Key;
  message?: { conversation?: string | null; extendedTextMessage?: { text?: string | null } | null } | null;
  messageTimestamp?: number | string;
};
export type WebhookBody = { event?: string; instance?: string; data?: UpsertItem | UpsertItem[] };

export type Parsed =
  | { ok: true; id: string; number: string; text: string; timestamp: number }
  | { ok: false; reason: string };

const PHONE = /^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/;

/**
 * Só conversas privadas viram lead; grupos, canais e status são descartados.
 * Mensagens podem chegar como @lid, com o telefone real em remoteJidAlt.
 */
export function resolveNumber(key: Key): string | null {
  const jid = key.remoteJid ?? '';
  const source = jid.endsWith('@lid') ? (key.remoteJidAlt ?? '') : jid;
  return PHONE.exec(source)?.[1] ?? null;
}

export function parseItem(item: UpsertItem): Parsed {
  const key = item.key;
  if (!key?.id || !key.remoteJid) return { ok: false, reason: 'sem-key' };
  // Precisa ser explicitamente false: na dúvida, não responde (evita loop).
  if (key.fromMe !== false) return { ok: false, reason: 'fromMe' };
  const number = resolveNumber(key);
  if (!number) return { ok: false, reason: `origem-${key.remoteJid.split('@')[1] ?? 'desconhecida'}` };
  const text = (item.message?.conversation ?? item.message?.extendedTextMessage?.text ?? '').trim();
  if (!text) return { ok: false, reason: 'sem-texto' };
  return { ok: true, id: key.id, number, text, timestamp: Number(item.messageTimestamp) || 0 };
}

export async function sendText(number: string, text: string): Promise<void> {
  const url = `${config.evolutionUrl}/message/sendText/${encodeURIComponent(config.evolutionInstance)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: config.evolutionApiKey },
    body: JSON.stringify({ number, text }),
    signal: AbortSignal.timeout(30_000),
  });
  // Corpo do erro fora do log: pode conter o número do cliente.
  if (!res.ok) throw new Error(`Evolution sendText HTTP ${res.status}`);
}
