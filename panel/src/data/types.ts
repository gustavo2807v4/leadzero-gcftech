/** Mesmo formato das tabelas do LeadZero (api/prisma/schema.prisma). */
export type Author = 'CUSTOMER' | 'AI' | 'HUMAN';
export type MeetingFormat = 'WHATSAPP' | 'MEET';

export type Message = {
  id: string;
  author: Author;
  text: string;
  sentAt: Date;
  /** Função executada pela IA logo depois desta mensagem (marcar, encaminhar...). */
  event?: { kind: 'reuniao' | 'remarcada' | 'cancelada' | 'recado'; label: string };
};

export type Meeting = {
  id: string;
  conversationId: string;
  startsAt: Date;
  format: MeetingFormat;
  name: string;
  business: string;
  need: string;
  summary: Record<string, string>;
  /** Criado pelo Google Agenda quando a reunião é no Meet. */
  meetLink?: string | null;
};

export type NoticeKind = 'reuniao' | 'pedido_de_contato' | 'reclamacao' | 'duvida' | 'negociacao' | 'outro';
export type Notice = {
  id: string;
  conversationId: string;
  kind: NoticeKind;
  title: string;
  detail: string;
  createdAt: Date;
};

export type Stage = 'novo' | 'qualificando' | 'convidado' | 'reuniao' | 'sem_interesse';

export type Conversation = {
  id: string;
  phone: string;
  /** Número de teste/equipe: aparece só no filtro "Teste" e fica fora das métricas. */
  internal?: boolean;
  name: string;
  business: string;
  segment: string;
  stage: Stage;
  /** IA pausada até essa data (alguém da equipe assumiu). */
  humanUntil: Date | null;
  unread: number;
  messages: Message[];
};

export type DailyPoint = { day: Date; leads: number; meetings: number };

export type Dataset = {
  now: Date;
  conversations: Conversation[];
  meetings: Meeting[];
  notices: Notice[];
  daily: DailyPoint[];
  funnel: { label: string; value: number }[];
  aiResponseSeconds: number;
  afterHoursShare: number;
  /** Os 14 dias anteriores, para comparar. */
  previous: { leads: number; meetings: number; aiResponseSeconds: number };
};
