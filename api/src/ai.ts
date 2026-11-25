import { setTimeout as sleep } from 'node:timers/promises';
import { config } from './config.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type ApiError = { error?: { code?: string | number; status?: string; type?: string } };

const TIMEOUT_MS = 20_000;
/** Espera antes de cada nova tentativa: duas, depois desiste. */
const RETRY_DELAYS_MS = [1_500, 4_000];
const MAX_RETRY_AFTER_MS = 10_000;

/** Falha passageira: limite de uso, erro do provedor, rede ou timeout. */
class TemporaryError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs = 0,
  ) {
    super(message);
  }
}

async function callAI(messages: ChatMessage[]): Promise<string> {
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.aiApiKey}` },
      body: JSON.stringify({
        model: config.aiModel,
        messages,
        temperature: 0.4,
        // O raciocínio pode consumir deste limite; folga para a resposta não sair vazia.
        max_completion_tokens: 2048,
        ...(config.aiReasoningEffort && { reasoning_effort: config.aiReasoningEffort }),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await res.json().catch((err: unknown) => {
      // Corpo que não é JSON vira null; timeout no meio da leitura continua sendo erro.
      if (err instanceof SyntaxError) return null;
      throw err;
    });
  } catch (err) {
    throw new TemporaryError(err instanceof Error && err.name === 'TimeoutError' ? 'IA timeout' : 'IA sem conexão');
  }

  // Mensagem do erro fora do log: pode ecoar a conversa do cliente.
  if (!res.ok) {
    const error = ((Array.isArray(body) ? body[0] : body) as ApiError | null)?.error;
    const message = `IA HTTP ${res.status} ${error?.status ?? error?.code ?? error?.type ?? ''}`.trim();
    if (res.status !== 429 && res.status < 500) throw new Error(message);
    throw new TemporaryError(message, (Number(res.headers.get('retry-after')) || 0) * 1000);
  }

  const data = body as { choices?: { finish_reason?: string; message?: { content?: string | null } }[] } | null;
  const choice = data?.choices?.[0];
  const text = choice?.message?.content?.trim();
  if (!text) throw new TemporaryError(`IA devolveu resposta vazia (${choice?.finish_reason ?? 'sem motivo'})`);
  return text;
}

/** Qualquer provedor com endpoint compatível com OpenAI (Gemini, Groq...). */
export async function askAI(
  messages: ChatMessage[],
  onRetry: (info: { attempt: number; waitMs: number; reason: string }) => void,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callAI(messages);
    } catch (err) {
      const delay = RETRY_DELAYS_MS[attempt];
      if (!(err instanceof TemporaryError) || delay === undefined) throw err;
      // Se o provedor pede uma espera longa demais para um chat, não adianta insistir.
      if (err.retryAfterMs > MAX_RETRY_AFTER_MS) throw err;
      // Variação para várias conversas não tentarem de novo ao mesmo tempo.
      const waitMs = Math.round(Math.max(delay, err.retryAfterMs) + Math.random() * 500);
      onRetry({ attempt: attempt + 1, waitMs, reason: err.message });
      await sleep(waitMs);
    }
  }
}
