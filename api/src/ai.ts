import { config } from './config.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type ApiError = { error?: { code?: string | number; status?: string; type?: string } };

/** Qualquer provedor com endpoint compatível com OpenAI (Gemini, Groq...). */
export async function askAI(messages: ChatMessage[]): Promise<string> {
  const res = await fetch(`${config.aiBaseUrl}/chat/completions`, {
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
    signal: AbortSignal.timeout(30_000),
  });
  // Mensagem do erro fora do log: pode ecoar a conversa do cliente.
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | ApiError[] | null;
    const error = (Array.isArray(body) ? body[0] : body)?.error;
    throw new Error(`IA HTTP ${res.status} ${error?.status ?? error?.code ?? error?.type ?? ''}`.trim());
  }

  const data = (await res.json()) as {
    choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  };
  const choice = data.choices?.[0];
  const text = choice?.message?.content?.trim();
  if (!text) throw new Error(`IA devolveu resposta vazia (${choice?.finish_reason ?? 'sem motivo'})`);
  return text;
}
