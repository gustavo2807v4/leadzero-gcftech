import { setTimeout as sleep } from 'node:timers/promises';
import { config } from './config.js';

export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
/** Volta inteira na chamada seguinte: o Gemini exige a assinatura que vem junto. */
export type AIMessage = { role: 'assistant'; content?: string | null; tool_calls?: ToolCall[] };
export type ChatMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string }
  | { role: 'tool'; tool_call_id: string; content: string }
  | AIMessage;
export type Tool = { type: 'function'; function: { name: string; description: string; parameters: object } };
export type OnRetry = (info: { attempt: number; waitMs: number; reason: string }) => void;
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

async function callAI(messages: ChatMessage[], tools: Tool[]): Promise<AIMessage> {
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.aiApiKey}` },
      body: JSON.stringify({
        model: config.aiModel,
        messages,
        tools,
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

  const data = body as { choices?: { finish_reason?: string; message?: AIMessage }[] } | null;
  const choice = data?.choices?.[0];
  const message = choice?.message;
  if (!message || (!message.content?.trim() && !message.tool_calls?.length)) {
    throw new TemporaryError(`IA devolveu resposta vazia (${choice?.finish_reason ?? 'sem motivo'})`);
  }
  return message;
}

/**
 * Resposta em JSON, sem ferramentas: usada para extrair dados de um texto.
 * Uma tentativa extra em falha passageira; null se não deu (quem chama segue sem).
 */
export async function askJSON(
  system: string,
  user: string,
  schema: object,
  model = config.aiSummaryModel,
): Promise<Record<string, unknown> | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${config.aiBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.aiApiKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature: 0,
          max_completion_tokens: 2048,
          response_format: { type: 'json_schema', json_schema: { name: 'dados', schema } },
          ...(config.aiReasoningEffort && { reasoning_effort: config.aiReasoningEffort }),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) throw new TemporaryError(`IA HTTP ${res.status}`);
      if (!res.ok) return null;
      const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
      const text = data.choices?.[0]?.message?.content?.trim() ?? '';
      // Alguns modelos ainda embrulham em ```json mesmo com response_format.
      const json = text.replace(/^```(?:json)?\s*|\s*```$/g, '');
      const parsed: unknown = JSON.parse(json);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch (err) {
      const temporary = err instanceof TemporaryError || (err instanceof Error && ['TimeoutError', 'TypeError'].includes(err.name));
      if (!temporary || attempt) return null;
      await sleep(RETRY_DELAYS_MS[0]!);
    }
  }
  return null;
}

/** Qualquer provedor com endpoint compatível com OpenAI (Gemini, Groq...). */
export async function askAI(messages: ChatMessage[], tools: Tool[], onRetry: OnRetry): Promise<AIMessage> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callAI(messages, tools);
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
