import { config } from './config.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export async function askAI(messages: ChatMessage[]): Promise<string> {
  const res = await fetch(`${config.groqUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.groqApiKey}` },
    body: JSON.stringify({
      model: config.groqModel,
      messages,
      temperature: 0.4,
      // O raciocínio do gpt-oss consome deste limite; folga para a resposta não sair vazia.
      max_completion_tokens: 1024,
      reasoning_effort: 'low',
      include_reasoning: false,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  // Corpo do erro fora do log: pode ecoar a conversa do cliente.
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; type?: string } } | null;
    throw new Error(`Groq HTTP ${res.status} ${body?.error?.code ?? body?.error?.type ?? ''}`.trim());
  }

  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Groq devolveu resposta vazia');
  return text;
}
