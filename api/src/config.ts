function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

const allowed = (process.env.ALLOWED_NUMBERS ?? '')
  .split(',')
  .map((n) => n.trim())
  .filter(Boolean);

const internal = (process.env.INTERNAL_NUMBERS ?? '')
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
  /** Modelo do resumo do lead (uma chamada por reunião). Vazio = o mesmo AI_MODEL. */
  aiSummaryModel: process.env.AI_SUMMARY_MODEL?.trim() || required('AI_MODEL'),
  /** Google Agenda: sem as três variáveis, a integração fica desligada. */
  google:
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim() && process.env.GOOGLE_REFRESH_TOKEN?.trim()
      ? {
          clientId: process.env.GOOGLE_CLIENT_ID.trim(),
          clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
          refreshToken: process.env.GOOGLE_REFRESH_TOKEN.trim(),
          /** Onde as reuniões viram eventos. */
          calendarId: process.env.GOOGLE_CALENDAR_ID?.trim() || 'primary',
          /** Agendas cujos compromissos bloqueiam horários (além da principal). */
          busyCalendars: (process.env.GOOGLE_BUSY_CALENDARS?.trim() || process.env.GOOGLE_CALENDAR_ID?.trim() || 'primary')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : undefined,
  evolutionUrl: required('EVOLUTION_URL').replace(/\/+$/, ''),
  evolutionInstance: required('EVOLUTION_INSTANCE'),
  evolutionApiKey: required('EVOLUTION_API_KEY'),
  /** Recebe os avisos de reunião. Vazio = sem aviso. */
  notifyNumber: process.env.NOTIFY_NUMBER?.trim() || undefined,
  /** Números internos (teste/equipe): a IA responde normal, mas eles não contam no painel. */
  internalNumbers: internal,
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
