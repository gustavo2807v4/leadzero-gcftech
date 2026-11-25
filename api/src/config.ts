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
  aiApiKey: required('AI_API_KEY'),
  aiBaseUrl: required('AI_BASE_URL').replace(/\/+$/, ''),
  aiModel: required('AI_MODEL'),
  aiReasoningEffort: process.env.AI_REASONING_EFFORT?.trim() || undefined,
  evolutionUrl: required('EVOLUTION_URL').replace(/\/+$/, ''),
  evolutionInstance: required('EVOLUTION_INSTANCE'),
  evolutionApiKey: required('EVOLUTION_API_KEY'),
};

/** Vazio = ninguém (padrão seguro). "*" = todos. */
export function isAllowed(number: string): boolean {
  return allowed.includes('*') || allowed.includes(number);
}
