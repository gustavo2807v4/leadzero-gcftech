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
  databaseUrl: required('DATABASE_URL'),
  aiApiKey: required('AI_API_KEY'),
  aiBaseUrl: required('AI_BASE_URL').replace(/\/+$/, ''),
  aiModel: required('AI_MODEL'),
  aiReasoningEffort: process.env.AI_REASONING_EFFORT?.trim() || undefined,
  evolutionUrl: required('EVOLUTION_URL').replace(/\/+$/, ''),
  evolutionInstance: required('EVOLUTION_INSTANCE'),
  evolutionApiKey: required('EVOLUTION_API_KEY'),
  /** Recebe os avisos de reunião. Vazio = sem aviso. */
  notifyNumber: process.env.NOTIFY_NUMBER?.trim() || undefined,
  /** Quanto tempo a IA fica calada depois da última mensagem de uma pessoa da equipe. */
  humanPauseMs: (Number(process.env.HUMAN_PAUSE_HOURS) || 12) * 3_600_000,
  /** Assina as sessões do painel. Vazio = API do painel desligada. */
  panelSessionSecret: process.env.PANEL_SESSION_SECRET?.trim() || undefined,
  panelPort: Number(process.env.PANEL_PORT) || 3001,
};

/** Vazio = ninguém (padrão seguro). "*" = todos. */
export function isAllowed(number: string): boolean {
  return allowed.includes('*') || allowed.includes(number);
}
