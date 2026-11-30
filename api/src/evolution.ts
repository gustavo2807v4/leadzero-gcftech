import { config } from './config.js';

type Key = { id?: string; fromMe?: boolean; remoteJid?: string; remoteJidAlt?: string };
type UpsertItem = {
  key?: Key;
  pushName?: string | null;
  message?: Record<string, unknown> | null;
  messageTimestamp?: number | string;
};
export type WebhookBody = { event?: string; instance?: string; data?: UpsertItem | UpsertItem[] };

export type Incoming = {
  id: string;
  fromMe: boolean;
  jid: string;
  /** null quando veio só o @lid; ver findPhoneByLid. */
  number: string | null;
  name?: string;
  /** Texto, ou um rótulo como "[áudio]" quando for mídia. */
  text: string;
  isText: boolean;
  timestamp: number;
};
export type Parsed = { ok: true; msg: Incoming } | { ok: false; reason: string };

const PHONE = /^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/;
const MEDIA: Record<string, string> = {
  audioMessage: '[áudio]',
  imageMessage: '[imagem]',
  videoMessage: '[vídeo]',
  documentMessage: '[documento]',
  stickerMessage: '[figurinha]',
  locationMessage: '[localização]',
  contactMessage: '[contato]',
};

const phoneOf = (jid?: string) => PHONE.exec(jid ?? '')?.[1] ?? null;
const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function readText(message: Record<string, unknown> | null | undefined): string {
  const extended = message?.extendedTextMessage as { text?: unknown } | undefined;
  return str(message?.conversation) || str(extended?.text);
}

/** Legenda de foto, vídeo ou documento. */
function readCaption(message: Record<string, unknown> | null | undefined, media: string | undefined): string {
  const part = media ? (message?.[media] as { caption?: unknown } | undefined) : undefined;
  return str(part?.caption);
}

/**
 * Só conversas privadas viram lead; grupos, canais e status são descartados.
 * Reações, exclusões e outros eventos sem texto nem mídia também.
 */
export function parseItem(item: UpsertItem): Parsed {
  const key = item.key;
  if (!key?.id || !key.remoteJid) return { ok: false, reason: 'sem-key' };
  if (typeof key.fromMe !== 'boolean') return { ok: false, reason: 'sem-fromMe' };
  const isLid = key.remoteJid.endsWith('@lid');
  const number = phoneOf(isLid ? key.remoteJidAlt : key.remoteJid);
  if (!number && !isLid) return { ok: false, reason: `origem-${key.remoteJid.split('@')[1] ?? 'desconhecida'}` };

  const text = readText(item.message);
  const media = Object.keys(item.message ?? {}).find((k) => k in MEDIA);
  if (!text && !media) return { ok: false, reason: 'sem-texto' };
  return {
    ok: true,
    msg: {
      id: key.id,
      fromMe: key.fromMe,
      jid: key.remoteJid,
      number,
      // Em mensagens nossas o pushName é o da GCF Tech, não o do cliente.
      name: key.fromMe ? undefined : str(item.pushName) || undefined,
      text: text || [MEDIA[media!]!, readCaption(item.message, media)].filter(Boolean).join(' '),
      isText: !!text,
      timestamp: Number(item.messageTimestamp) || 0,
    },
  };
}

function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${config.evolutionUrl}${path}/${encodeURIComponent(config.evolutionInstance)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: config.evolutionApiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
}

const lidCache = new Map<string, string>();

/** O celular pode mandar só o @lid. As mensagens que o cliente enviou guardam o telefone real. */
export async function findPhoneByLid(lid: string): Promise<string | null> {
  const cached = lidCache.get(lid);
  if (cached) return cached;
  const res = await post('/chat/findMessages', { where: { key: { remoteJid: lid } }, page: 1, offset: 50 });
  if (!res.ok) throw new Error(`Evolution findMessages HTTP ${res.status}`);
  const data = (await res.json()) as { messages?: { records?: { key?: Key }[] } };
  for (const { key } of data.messages?.records ?? []) {
    const phone = key?.remoteJid === lid ? phoneOf(key.remoteJidAlt) : null;
    if (phone) {
      lidCache.set(lid, phone);
      return phone;
    }
  }
  return null;
}

/** Devolve o id da mensagem no WhatsApp. */
export async function sendText(number: string, text: string): Promise<string> {
  const res = await post('/message/sendText', { number, text });
  // Corpo do erro fora do log: pode conter o número do cliente.
  if (!res.ok) throw new Error(`Evolution sendText HTTP ${res.status}`);
  const data = (await res.json()) as { key?: { id?: string } };
  if (!data.key?.id) throw new Error('Evolution sendText sem id');
  return data.key.id;
}
