import { Bot, CalendarCheck, CalendarClock, CalendarX, Hand, Megaphone, Mic, Phone, Search, SendHorizontal, Video } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Pill, StageBadge } from '../components/ui';
import type { Conversation, Dataset, Message } from '../data/types';
import { fmtAgo, fmtDay, fmtHour, fmtPhone, sameDay } from '../lib/format';

const FILTERS = [
  { key: 'todas', label: 'Todas' },
  { key: 'ia', label: 'IA atendendo' },
  { key: 'humano', label: 'Você assumiu' },
  { key: 'reuniao', label: 'Com reunião' },
  { key: 'interno', label: 'Teste' },
] as const;
type Filter = (typeof FILTERS)[number]['key'];

const EVENT_ICON = { reuniao: CalendarCheck, remarcada: CalendarClock, cancelada: CalendarX, recado: Megaphone };

function preview(m: Message): string {
  const who = m.author === 'AI' ? 'IA: ' : m.author === 'HUMAN' ? 'Você: ' : '';
  return who + (m.text === '[áudio]' ? 'Mensagem de voz' : m.text);
}

export function Conversations({
  data,
  selectedId,
  onHuman,
}: {
  data: Dataset;
  selectedId?: string;
  /** Dados reais: pausa ou devolve a conversa para a IA no servidor. Na demonstração fica só no navegador. */
  onHuman?: (conversationId: string, human: boolean) => Promise<void>;
}) {
  const [filter, setFilter] = useState<Filter>('todas');
  const [query, setQuery] = useState('');
  // Pausas feitas pelo painel nesta sessão, até os dados serem recarregados.
  const [paused, setPaused] = useState<Record<string, Date | null>>({});
  // Dados novos do servidor já trazem o estado certo.
  useEffect(() => setPaused({}), [data]);
  const humanUntil = (c: Conversation) => (c.id in paused ? paused[c.id] : c.humanUntil) ?? null;
  const isHuman = (c: Conversation) => !!humanUntil(c) && humanUntil(c)! > data.now;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.conversations.filter((c) => {
      if (q && !`${c.name} ${c.business}`.toLowerCase().includes(q)) return false;
      // Conversas de teste só aparecem no filtro "Teste"; nos demais, ficam de fora.
      if (c.internal) return filter === 'interno';
      if (filter === 'interno') return false;
      if (filter === 'ia') return !isHuman(c);
      if (filter === 'humano') return isHuman(c);
      if (filter === 'reuniao') return c.stage === 'reuniao';
      return true;
    });
  }, [data, filter, query, paused]);

  const selected =
    data.conversations.find((c) => c.id === selectedId) ?? data.conversations.find((c) => c.id === 'c1') ?? data.conversations[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: 'end' });
    setError('');
  }, [selected?.id]);

  if (!selected) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="text-[20px] font-bold tracking-tight">Conversas</h1>
        <p className="text-[13.5px] text-ink-3">Nenhuma conversa ainda. Quando alguém mandar mensagem no WhatsApp, ela aparece aqui.</p>
      </div>
    );
  }
  const meeting = data.meetings.find((m) => m.conversationId === selected.id && m.startsAt > data.now);
  const human = isHuman(selected);

  async function toggleHuman() {
    const id = selected!.id;
    setBusy(true);
    setError('');
    try {
      await onHuman?.(id, !human);
      setPaused((p) => ({ ...p, [id]: human ? null : new Date(Date.now() + 12 * 3600_000) }));
    } catch {
      setError('Não foi possível alterar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid h-full min-h-[640px] grid-cols-1 md:grid-cols-[320px_1fr] 2xl:grid-cols-[340px_1fr_320px]">
      {/* Lista */}
      <div className="flex min-h-0 flex-col border-line bg-surface md:border-r">
        <div className="px-4 pt-5 pb-3">
          <h1 className="text-[20px] font-bold tracking-tight">Conversas</h1>
          <label className="mt-3 flex items-center gap-2 rounded-xl border border-line bg-bg px-3 py-2 focus-within:border-primary">
            <Search size={16} className="text-ink-3" aria-hidden />
            <span className="sr-only">Buscar conversa</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome ou empresa"
              className="w-full bg-transparent text-[13.5px] outline-none placeholder:text-ink-3"
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar conversas">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                  filter === f.key ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {list.map((c) => {
            const last = c.messages.at(-1)!;
            const active = c.id === selected.id;
            return (
              <li key={c.id}>
                <a
                  href={`#/conversas/${c.id}`}
                  aria-current={active ? 'true' : undefined}
                  className={`flex gap-3 rounded-xl px-3 py-3 transition-colors ${active ? 'bg-primary-soft' : 'hover:bg-surface-2'}`}
                >
                  <Avatar name={c.name} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13.5px] font-semibold">{c.name}</span>
                      <span className={`shrink-0 text-[11.5px] ${c.unread ? 'font-semibold text-primary' : 'text-ink-3'}`}>{fmtAgo(last.sentAt, data.now)}</span>
                    </div>
                    <div className="truncate text-[12.5px] text-ink-3">{preview(last)}</div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <StageBadge stage={c.stage} />
                      {isHuman(c) && (
                        <Pill tone="warn">
                          <Hand size={11} aria-hidden /> Você
                        </Pill>
                      )}
                      {c.unread > 0 && <span className="ml-auto size-2 rounded-full bg-primary" aria-label="Não lida" />}
                    </div>
                  </div>
                </a>
              </li>
            );
          })}
          {!list.length && <li className="px-3 py-8 text-center text-[13px] text-ink-3">Nenhuma conversa com esse filtro.</li>}
        </ul>
      </div>

      {/* Conversa */}
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-5 py-3">
          <Avatar name={selected.name} size={40} />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{selected.name}</div>
            <div className="truncate text-[12.5px] text-ink-3">
              {[selected.business, fmtPhone(selected.phone)].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {human ? (
              <Pill tone="warn">
                <Hand size={12} aria-hidden /> Você assumiu · IA volta às {fmtHour(humanUntil(selected)!)}
              </Pill>
            ) : (
              <Pill tone="good">
                <Bot size={12} aria-hidden /> IA atendendo
              </Pill>
            )}
            {error && <span className="text-[12px] text-bad">{error}</span>}
            <button
              onClick={toggleHuman}
              disabled={busy}
              className="cursor-pointer rounded-lg disabled:cursor-wait disabled:opacity-60 border border-line px-3 py-1.5 text-[12.5px] font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {human ? 'Devolver para a IA' : 'Assumir conversa'}
            </button>
          </div>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto bg-chat px-4 py-5 sm:px-8">
          <div className="mx-auto flex max-w-[760px] flex-col gap-1.5">
            {selected.messages.map((m, i) => {
              const prev = selected.messages[i - 1];
              const newDay = !prev || !sameDay(prev.sentAt, m.sentAt);
              const mine = m.author !== 'CUSTOMER';
              const firstOfRun = !prev || prev.author !== m.author || newDay;
              const EventIcon = m.event ? EVENT_ICON[m.event.kind] : null;
              return (
                <div key={m.id} className="contents">
                  {newDay && (
                    <div className="my-3 self-center rounded-full bg-surface px-3 py-1 text-[11.5px] font-medium text-ink-3 shadow-sm">
                      {sameDay(m.sentAt, data.now) ? 'Hoje' : fmtDay(m.sentAt)}
                    </div>
                  )}
                  <div className={`flex ${mine ? 'justify-end' : 'justify-start'} ${firstOfRun ? 'mt-2' : ''}`}>
                    <div
                      className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed shadow-sm ${
                        m.author === 'CUSTOMER' ? 'rounded-tl-md bg-bubble-in' : m.author === 'AI' ? 'rounded-tr-md bg-bubble-out' : 'rounded-tr-md bg-bubble-human'
                      }`}
                    >
                      {firstOfRun && mine && (
                        <div className={`mb-0.5 flex items-center gap-1 text-[11.5px] font-semibold ${m.author === 'AI' ? 'text-good' : 'text-primary'}`}>
                          {m.author === 'AI' ? <Bot size={12} aria-hidden /> : <Hand size={12} aria-hidden />}
                          {m.author === 'AI' ? 'Agente LeadZero' : 'Gustavo'}
                        </div>
                      )}
                      {m.text === '[áudio]' ? (
                        <span className="inline-flex items-center gap-2 text-ink-2">
                          <span className="inline-flex size-7 items-center justify-center rounded-full bg-good-soft text-good">
                            <Mic size={14} aria-hidden />
                          </span>
                          Mensagem de voz · 0:14
                        </span>
                      ) : (
                        <span className="whitespace-pre-wrap">{m.text}</span>
                      )}
                      <span className="float-right mt-1.5 ml-3 text-[10.5px] text-ink-3">{fmtHour(m.sentAt)}</span>
                    </div>
                  </div>
                  {m.event && EventIcon && (
                    <div className="my-2 flex items-center gap-2 self-center rounded-xl border border-line bg-surface px-3 py-1.5 text-[12px] font-medium text-ink-2">
                      <EventIcon size={14} className={m.event.kind === 'recado' ? 'text-primary' : 'text-good'} aria-hidden />
                      {m.event.label}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={chatEnd} />
          </div>
        </div>

        <div className="border-t border-line bg-surface px-4 py-3">
          <div className="mx-auto flex max-w-[760px] items-center gap-2 rounded-xl border border-line bg-bg px-3 py-2.5 text-[13px] text-ink-3">
            {human ? 'Responda pelo WhatsApp: a IA está pausada nesta conversa.' : 'A IA está respondendo esta conversa. Assuma para responder você mesmo.'}
            <SendHorizontal size={16} className="ml-auto" aria-hidden />
          </div>
        </div>
      </div>

      {/* Perfil do lead */}
      <aside className="scroll-thin hidden min-h-0 overflow-y-auto border-l border-line bg-surface p-5 2xl:block" aria-label="Perfil do lead">
        <div className="flex flex-col items-center text-center">
          <Avatar name={selected.name} size={64} />
          <div className="mt-3 text-[16px] font-semibold">{selected.name}</div>
          <div className="text-[13px] text-ink-3">{selected.business}</div>
          <div className="mt-2">
            <StageBadge stage={selected.stage} />
          </div>
        </div>

        {meeting && (
          <div className="mt-5 rounded-xl border border-line p-4">
            <div className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Reunião</div>
            <div className="mt-2 text-[14px] font-semibold">
              {fmtDay(meeting.startsAt)} · {fmtHour(meeting.startsAt)}
            </div>
            <div className="mt-1.5">
              {meeting.format === 'MEET' ? (
                <Pill tone="primary"><Video size={12} aria-hidden /> Google Meet · enviar link antes</Pill>
              ) : (
                <Pill tone="good"><Phone size={12} aria-hidden /> Ligação no WhatsApp</Pill>
              )}
            </div>
            <p className="mt-2.5 text-[13px] text-ink-2">{meeting.need}</p>
          </div>
        )}

        <div className="mt-5">
          <div className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Resumo do lead</div>
          <dl className="mt-2 space-y-2.5">
            {Object.entries({ Segmento: selected.segment, ...(meeting?.summary ?? {}) }).filter(([, v]) => v).map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12px] text-ink-3">{k}</dt>
                <dd className="text-[13px] text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 rounded-xl bg-surface-2 px-3 py-2.5 text-[12px] leading-snug text-ink-3">
            Coletado pela IA durante a conversa. Campos que o cliente não disse ficam de fora.
          </p>
        </div>
      </aside>
    </div>
  );
}
