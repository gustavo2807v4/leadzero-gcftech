function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

const allowed = (process.env.ALLOWED_NUMBERS ?? '')
  .split(',')
  .map((n) => n.trim())
  .filter(Boolean);

export const config = {
  port: Number(process.env.PORT) || 3000,
  groqApiKey: required('GROQ_API_KEY'),
  groqUrl: process.env.GROQ_URL?.trim() || 'https://api.groq.com/openai/v1',
  groqModel: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b',
  evolutionUrl: required('EVOLUTION_URL').replace(/\/+$/, ''),
  evolutionInstance: required('EVOLUTION_INSTANCE'),
  evolutionApiKey: required('EVOLUTION_API_KEY'),
};

/** Vazio = ninguém (padrão seguro). "*" = todos. */
export function isAllowed(number: string): boolean {
  return allowed.includes('*') || allowed.includes(number);
}
