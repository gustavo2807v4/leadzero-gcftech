import { ChevronLeft, ChevronRight, MessageSquareText, Phone, Utensils, Video } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Card, DemoBadge, PageHeader, Pill } from '../components/ui';
import type { Dataset, Meeting } from '../data/types';
import { fmtDay, fmtHour, fmtShortDay, sameDay } from '../lib/format';

/** Mesmas regras do agendamento real (api/src/agenda.ts). */
const MORNING = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'];
const AFTERNOON = ['13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30'];
const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex'];

function mondayOf(d: Date): Date {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  const wd = m.getDay();
  m.setDate(m.getDate() - (wd === 0 ? 6 : wd - 1));
  return m;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function Slot({ meeting, selected, onSelect }: { meeting?: Meeting; selected: boolean; onSelect: (m: Meeting) => void }) {
  if (!meeting) return <div className="h-full rounded-md" />;
  const meet = meeting.format === 'MEET';
  return (
    <button
      onClick={() => onSelect(meeting)}
      className={`flex h-full w-full cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border-l-[3px] px-2 text-left text-[12px] transition-[filter] hover:brightness-95 ${
        meet ? 'border-primary bg-primary-soft text-primary' : 'border-good bg-good-soft text-good'
      } ${selected ? 'ring-2 ring-ink/70' : ''}`}
      aria-label={`${meeting.name}, ${fmtHour(meeting.startsAt)}, ${meet ? 'Google Meet' : 'WhatsApp'}`}
    >
      {meet ? <Video size={12} className="shrink-0" aria-hidden /> : <Phone size={12} className="shrink-0" aria-hidden />}
      <span className="shrink-0 font-semibold">{meeting.name.split(' ')[0]}</span>
      <span className="hidden min-w-0 truncate opacity-80 xl:inline">· {meeting.business}</span>
    </button>
  );
}

export function Agenda({ data, selectedId, demo }: { data: Dataset; selectedId?: string; demo: boolean }) {
  const firstUpcoming = data.meetings.find((m) => m.startsAt > data.now);
  const [week, setWeek] = useState(() => mondayOf(firstUpcoming?.startsAt ?? data.now));
  const [selected, setSelected] = useState<Meeting | undefined>(() => data.meetings.find((m) => m.id === selectedId) ?? firstUpcoming);

  const days = WEEKDAYS.map((_, i) => {
    const d = new Date(week);
    d.setDate(week.getDate() + i);
    return d;
  });
  const inWeek = data.meetings.filter((m) => days.some((d) => sameDay(d, m.startsAt)));
  const at = (day: Date, time: string) => inWeek.find((m) => sameDay(m.startsAt, day) && hhmm(m.startsAt) === time);
  const shift = (n: number) =>
    setWeek((w) => {
      const d = new Date(w);
      d.setDate(w.getDate() + 7 * n);
      return d;
    });
  const meetCount = inWeek.filter((m) => m.format === 'MEET').length;

  const row = (time: string) => (
    <div key={time} className="contents">
      <div className="pr-3 text-right text-[11.5px] leading-[34px] text-ink-3 tabular-nums">{time}</div>
      {days.map((d) => {
        const closed = d <= data.now;
        return (
          <div key={d.toISOString()} className={`h-[34px] border-t border-line p-[3px] ${closed ? 'bg-surface-2/60' : ''}`}>
            <Slot meeting={at(d, time)} selected={selected?.id === at(d, time)?.id} onSelect={setSelected} />
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="pb-10">
      <PageHeader title="Agenda" subtitle="Reuniões que a IA marcou com você · 30 minutos cada" right={demo ? <DemoBadge /> : undefined} />

      <div className="grid gap-4 px-6 lg:px-8 2xl:grid-cols-[1fr_340px]">
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
            <div className="flex items-center gap-1">
              <button onClick={() => shift(-1)} className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2" aria-label="Semana anterior">
                <ChevronLeft size={18} />
              </button>
              <button onClick={() => shift(1)} className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2" aria-label="Próxima semana">
                <ChevronRight size={18} />
              </button>
            </div>
            <div className="text-[15px] font-semibold">
              {fmtShortDay(days[0]!)} a {fmtShortDay(days[4]!)}
            </div>
            <div className="text-[13px] text-ink-3">
              {inWeek.length} {inWeek.length === 1 ? 'reunião' : 'reuniões'} · {meetCount} por Meet · {inWeek.length - meetCount} por WhatsApp
            </div>
            <div className="ml-auto flex items-center gap-3 text-[12px] text-ink-2">
              <span className="inline-flex items-center gap-1.5"><Video size={13} className="text-primary" aria-hidden /> Google Meet</span>
              <span className="inline-flex items-center gap-1.5"><Phone size={13} className="text-good" aria-hidden /> Ligação no WhatsApp</span>
            </div>
          </div>

          <div className="scroll-thin overflow-x-auto px-4 pt-3 pb-4">
            <div className="grid min-w-[620px] grid-cols-[52px_repeat(5,minmax(0,1fr))]">
              <div />
              {days.map((d, i) => {
                const today = sameDay(d, data.now);
                return (
                  <div key={i} className="pb-2 text-center">
                    <div className="text-[11.5px] font-medium tracking-wide text-ink-3 uppercase">{WEEKDAYS[i]}</div>
                    <div className={`mx-auto mt-0.5 inline-flex size-8 items-center justify-center rounded-full text-[14px] font-semibold ${today ? 'bg-primary text-on-primary' : ''}`}>
                      {d.getDate()}
                    </div>
                  </div>
                );
              })}
              {MORNING.map(row)}
              <div className="pr-3 text-right text-[11.5px] leading-[30px] text-ink-3">12:00</div>
              <div className="lunch col-span-5 flex h-[30px] items-center justify-center gap-1.5 border-t border-line text-[12px] font-medium text-ink-3">
                <Utensils size={13} aria-hidden /> Almoço · sem reuniões até 13:30
              </div>
              {AFTERNOON.map(row)}
            </div>
            <p className="mt-3 text-[12px] text-ink-3">
              A IA só oferece horários livres, de segunda a sexta, a partir do dia seguinte. Dias anteriores aparecem em cinza.
            </p>
          </div>
        </Card>

        <Card title="Detalhes da reunião">
          {selected ? (
            <div className="px-5 pb-5">
              <div className="flex items-center gap-3 pt-1">
                <Avatar name={selected.name} size={44} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold">{selected.name}</div>
                  <div className="truncate text-[13px] text-ink-3">{selected.business}</div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-surface-2 px-3 py-2.5">
                  <div className="text-[11.5px] text-ink-3">Quando</div>
                  <div className="text-[13.5px] font-semibold">{fmtDay(selected.startsAt)}</div>
                  <div className="text-[13px] text-ink-2 tabular-nums">
                    {fmtHour(selected.startsAt)} – {fmtHour(new Date(selected.startsAt.getTime() + 30 * 60_000))}
                  </div>
                </div>
                <div className="rounded-xl bg-surface-2 px-3 py-2.5">
                  <div className="text-[11.5px] text-ink-3">Formato</div>
                  <div className="mt-1">
                    {selected.format === 'MEET' ? (
                      <Pill tone="primary"><Video size={12} aria-hidden /> Google Meet</Pill>
                    ) : (
                      <Pill tone="good"><Phone size={12} aria-hidden /> WhatsApp</Pill>
                    )}
                  </div>
                  {selected.format === 'MEET' && selected.meetLink ? (
                    <a
                      href={selected.meetLink}
                      target="_blank"
                      rel="noreferrer"
                      title={selected.meetLink}
                      className="mt-1 block truncate text-[11.5px] font-semibold text-primary hover:underline"
                    >
                      Abrir no Meet ↗
                    </a>
                  ) : (
                    <div className="mt-1 text-[11.5px] text-ink-3">{selected.format === 'MEET' ? 'Enviar o link antes' : 'Ligar deste número'}</div>
                  )}
                </div>
              </div>
              <div className="mt-4">
                <div className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Precisa de</div>
                <p className="mt-1 text-[13.5px]">{selected.need}</p>
              </div>
              <dl className="mt-4 space-y-2.5">
                {Object.entries(selected.summary).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[12px] text-ink-3">{k}</dt>
                    <dd className="text-[13px]">{v}</dd>
                  </div>
                ))}
              </dl>
              <a
                href={`#/conversas/${selected.conversationId}`}
                className="mt-5 flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-[13.5px] font-semibold text-on-primary transition-opacity hover:opacity-90"
              >
                <MessageSquareText size={16} aria-hidden /> Ver conversa com a IA
              </a>
            </div>
          ) : (
            <p className="px-5 pb-5 text-[13px] text-ink-3">Selecione uma reunião na agenda.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
