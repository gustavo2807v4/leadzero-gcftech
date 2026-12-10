import { askJSON, type ChatMessage } from './ai.js';

/** Campos do registro do lead: nome do parâmetro, rótulo no aviso. */
export const PROFILE = [
  ['empresa', 'Empresa'],
  ['segmento', 'Segmento'],
  ['cargo', 'Cargo'],
  ['objetivo', 'Objetivo'],
  ['problema', 'Problema'],
  ['processo_atual', 'Processo atual'],
  ['solucao_de_interesse', 'Solução de interesse'],
  ['impacto', 'Impacto percebido'],
  ['nivel_de_interesse', 'Nível de interesse'],
  ['duvidas_e_objecoes', 'Dúvidas e objeções'],
] as const;

export type Profile = Partial<Record<(typeof PROFILE)[number][0], string>>;

const MAX = 200;

const SYSTEM = `Você lê uma conversa de WhatsApp entre um cliente e o assistente comercial da GCF Tech e preenche a ficha do cliente para o Gustavo, que vai conversar com ele.
Regras:
- Use só o que o CLIENTE disse ou confirmou. O que só o assistente sugeriu não conta.
- Campo sem informação fica como texto vazio. Nunca invente nem deduza além do que foi dito.
- Frases curtas e objetivas, em português, com no máximo 25 palavras por campo.
- nivel_de_interesse: alto, médio ou baixo, com o motivo em poucas palavras, a partir do comportamento do cliente.
- duvidas_e_objecoes: perguntas ou receios que o cliente trouxe (preço, prazo, tempo...).`;

const SCHEMA = {
  type: 'object',
  properties: Object.fromEntries(PROFILE.map(([key, label]) => [key, { type: 'string', description: label }])),
  required: PROFILE.map(([key]) => key),
};

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX) : '');
/** "não informado", "-", "n/a": o modelo às vezes preenche o vazio com isso. */
const EMPTY = /^(n[ãa]o (informad|mencionad|dit)\w*|nenhum\w*|-+|n\/?a|null|desconhecid\w*)\.?$/i;

/** Ficha do lead a partir da conversa. Vazio se a IA falhar: quem chama segue sem. */
export async function extractProfile(chat: ChatMessage[]): Promise<Profile> {
  const transcript = chat
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => `${m.role === 'user' ? 'Cliente' : 'Assistente'}: ${m.content as string}`)
    .join('\n');
  if (!transcript) return {};
  const data = await askJSON(SYSTEM, transcript, SCHEMA);
  if (!data) return {};
  const out: Profile = {};
  for (const [key] of PROFILE) {
    const value = clean(data[key]);
    if (value && !EMPTY.test(value)) out[key] = value;
  }
  return out;
}

/** Junta o que a IA mandou na função com a ficha extraída: o que veio na função tem prioridade. */
export function profileText(fromTool: Profile, extracted: Profile): string | null {
  const lines = PROFILE.map(([key, label]) => {
    const value = fromTool[key] || extracted[key];
    return value && `${label}: ${value}`;
  }).filter(Boolean);
  return lines.length ? lines.join('\n') : null;
}
