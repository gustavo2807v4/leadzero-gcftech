import { CalendarCheck, Clock3, Megaphone, MessageCircleWarning, MoonStar, Percent, UserPlus, Video, Phone, Zap } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TooltipProps } from 'recharts';
import { Avatar, Card, DemoBadge, KpiTile, PageHeader, Pill } from '../components/ui';
import type { Dataset, NoticeKind } from '../data/types';
import { delta, fmtAgo, fmtDay, fmtHour, fmtShortDay, pct } from '../lib/format';

const SERIES = [
  { key: 'leads', label: 'Leads novos', color: 'var(--series-1)' },
  { key: 'meetings', label: 'Reuniões marcadas', color: 'var(--series-2)' },
] as const;

function ChartTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const day = (payload[0]!.payload as { day: Date }).day;
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px] shadow-lg">
      <div className="mb-1 font-semibold text-ink">{fmtDay(day)}</div>
      {SERIES.map((s) => {
        const v = payload.find((p) => p.dataKey === s.key)?.value ?? 0;
        return (
          <div key={s.key} className="flex items-center gap-2 text-ink-2">
            <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.label}
            <span className="ml-auto pl-4 font-semibold text-ink tabular-nums">{v}</span>
          </div>
        );
      })}
    </div>
  );
}

const NOTICE_ICON: Record<NoticeKind, { icon: typeof Megaphone; tone: 'good' | 'primary' | 'bad' | 'warn' }> = {
  reuniao: { icon: CalendarCheck, tone: 'good' },
  pedido_de_contato: { icon: Megaphone, tone: 'primary' },
  reclamacao: { icon: MessageCircleWarning, tone: 'bad' },
  duvida: { icon: MessageCircleWarning, tone: 'warn' },
  negociacao: { icon: Megaphone, tone: 'warn' },
  outro: { icon: Megaphone, tone: 'primary' },
};
const TONE_BG = { good: 'bg-good-soft text-good', primary: 'bg-primary-soft text-primary', bad: 'bg-bad-soft text-bad', warn: 'bg-warn-soft text-warn' };

export function Overview({ data, demo }: { data: Dataset; demo: boolean }) {
  const previousPeriod = data.previous;
  const leads = data.daily.reduce((n, d) => n + d.leads, 0);
  const booked = data.daily.reduce((n, d) => n + d.meetings, 0);
  const conversion = leads ? booked / leads : 0;
  const prevConversion = previousPeriod.leads ? previousPeriod.meetings / previousPeriod.leads : 0;
  const top = data.funnel[0]!.value || 1;
  const upcoming = data.meetings.filter((m) => m.startsAt > data.now).slice(0, 5);

  return (
    <div className="pb-10">
      <PageHeader
        title="Visão geral"
        subtitle={`Últimos 14 dias · ${fmtShortDay(data.daily[0]!.day)} a ${fmtShortDay(data.now)}`}
        right={demo ? <DemoBadge /> : undefined}
      />

      <div className="grid gap-4 px-6 sm:grid-cols-2 xl:grid-cols-4 lg:px-8">
        <KpiTile icon={UserPlus} label="Leads novos" value={String(leads)} change={previousPeriod.leads ? delta(leads, previousPeriod.leads) : undefined} hint={`${previousPeriod.leads} nos 14 dias anteriores`} />
        <KpiTile icon={CalendarCheck} label="Reuniões marcadas pela IA" value={String(booked)} change={previousPeriod.meetings ? delta(booked, previousPeriod.meetings) : undefined} hint={`${previousPeriod.meetings} nos 14 dias anteriores`} />
        <KpiTile icon={Percent} label="Conversão em reunião" value={pct(conversion)} change={prevConversion ? delta(conversion, prevConversion) : undefined} hint={previousPeriod.leads ? `Era ${pct(prevConversion)} no período anterior` : 'Sem período anterior para comparar'} />
        <KpiTile
          icon={Zap}
          label="Tempo de resposta da IA"
          value={`${data.aiResponseSeconds.toLocaleString('pt-BR')} s`}
          change={previousPeriod.aiResponseSeconds ? delta(data.aiResponseSeconds, previousPeriod.aiResponseSeconds) : undefined}
          goodWhenUp={false}
          hint="Média por mensagem, 24 horas por dia"
        />
      </div>

      <div className="mt-4 grid gap-4 px-6 lg:px-8 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title="Leads e reuniões por dia"
          action={
            <div className="flex items-center gap-4 text-[12.5px] text-ink-2">
              {SERIES.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </span>
              ))}
            </div>
          }
        >
          <div className="h-[340px] px-2 pb-3" role="img" aria-label={`Gráfico de barras: ${leads} leads e ${booked} reuniões nos últimos 14 dias`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.daily} barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--grid)" />
                <XAxis
                  dataKey="day"
                  tickFormatter={(d: Date) => fmtShortDay(d)}
                  tick={{ fill: 'var(--text-3)', fontSize: 11.5 }}
                  axisLine={false}
                  tickLine={false}
                  interval={1}
                />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-3)', fontSize: 11.5 }} axisLine={false} tickLine={false} width={40} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--surface-2)' }} />
                {SERIES.map((s) => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={18} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Do primeiro “oi” à reunião">
          <ol className="space-y-3.5 px-5 pt-2 pb-5">
            {data.funnel.map((step, i) => (
              <li key={step.label}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="text-ink-2">{step.label}</span>
                  <span className="font-semibold text-ink tabular-nums">
                    {step.value}
                    {i > 0 && <span className="ml-1.5 font-medium text-ink-3">{pct(step.value / top)}</span>}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 rounded-full bg-surface-2">
                  <div className="h-full rounded-full" style={{ width: `${(step.value / top) * 100}%`, background: 'var(--series-1)' }} />
                </div>
              </li>
            ))}
          </ol>
          <div className="mx-5 mb-5 flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
            <MoonStar size={18} className="shrink-0 text-primary" aria-hidden />
            <p className="text-[12.5px] leading-snug text-ink-2">
              <span className="font-semibold text-ink">{pct(data.afterHoursShare)} dos leads</span> chegaram fora do horário comercial e foram atendidos na hora.
            </p>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 px-6 lg:px-8 xl:grid-cols-2">
        <Card title="Próximas reuniões" action={<a href="#/agenda" className="text-[13px] font-semibold text-primary hover:underline">Ver agenda</a>}>
          <ul className="divide-y divide-line px-2 pb-2">
            {!upcoming.length && <li className="px-3 py-8 text-center text-[13px] text-ink-3">Nenhuma reunião marcada.</li>}
            {upcoming.map((m) => (
              <li key={m.id}>
                <a href={`#/conversas/${m.conversationId}`} className="flex items-center gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-surface-2">
                  <Avatar name={m.name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold">{m.name}</div>
                    <div className="truncate text-[12.5px] text-ink-3">
                      {m.business} · {m.need}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[13px] font-semibold tabular-nums">
                      {fmtDay(m.startsAt)} · {fmtHour(m.startsAt)}
                    </div>
                    <div className="mt-0.5 flex justify-end">
                      {m.format === 'MEET' ? (
                        <Pill tone="primary"><Video size={12} aria-hidden /> Meet</Pill>
                      ) : (
                        <Pill tone="good"><Phone size={12} aria-hidden /> WhatsApp</Pill>
                      )}
                    </div>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Avisos enviados para você" action={<span className="inline-flex items-center gap-1 text-[12.5px] text-ink-3"><Clock3 size={13} aria-hidden /> no seu WhatsApp</span>}>
          <ul className="divide-y divide-line px-2 pb-2">
            {!data.notices.length && <li className="px-3 py-8 text-center text-[13px] text-ink-3">Nenhum aviso ainda.</li>}
            {data.notices.slice(0, 5).map((n) => {
              const { icon: Icon, tone } = NOTICE_ICON[n.kind];
              return (
                <li key={n.id}>
                  <a href={`#/conversas/${n.conversationId}`} className="flex items-start gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-surface-2">
                    <span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${TONE_BG[tone]}`}>
                      <Icon size={17} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13.5px] font-semibold">{n.title}</span>
                        <span className="shrink-0 text-[12px] text-ink-3">{fmtAgo(n.createdAt, data.now)}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2">{n.detail}</p>
                    </div>
                  </a>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </div>
  );
}
