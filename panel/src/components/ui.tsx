import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Stage } from '../data/types';
import { initials } from '../lib/format';

export function Card({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-surface ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const TINTS = ['bg-primary-soft text-primary', 'bg-good-soft text-good', 'bg-warn-soft text-warn', 'bg-surface-2 text-ink-2'];

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const tint = TINTS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${tint}`}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  );
}

const STAGES: Record<Stage, { label: string; cls: string }> = {
  novo: { label: 'Novo', cls: 'bg-primary-soft text-primary' },
  qualificando: { label: 'Qualificando', cls: 'bg-surface-2 text-ink-2' },
  convidado: { label: 'Convite feito', cls: 'bg-warn-soft text-warn' },
  reuniao: { label: 'Reunião marcada', cls: 'bg-good-soft text-good' },
  sem_interesse: { label: 'Sem interesse', cls: 'bg-surface-2 text-ink-3' },
};

export function StageBadge({ stage }: { stage: Stage }) {
  const s = STAGES[stage];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${s.cls}`}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {s.label}
    </span>
  );
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'primary' | 'bad' }) {
  const cls = {
    neutral: 'bg-surface-2 text-ink-2',
    good: 'bg-good-soft text-good',
    warn: 'bg-warn-soft text-warn',
    primary: 'bg-primary-soft text-primary',
    bad: 'bg-bad-soft text-bad',
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${cls}`}>{children}</span>;
}

export function KpiTile({
  icon: Icon,
  label,
  value,
  hint,
  change,
  goodWhenUp = true,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  change?: number;
  goodWhenUp?: boolean;
}) {
  const up = (change ?? 0) >= 0;
  const good = up === goodWhenUp;
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-center gap-2 text-ink-2">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
          <Icon size={16} aria-hidden />
        </span>
        <span className="text-[13px] font-medium">{label}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-[30px] leading-none font-bold tracking-tight text-ink tabular-nums">{value}</span>
        {change !== undefined && (
          <span className={`inline-flex items-center text-[12.5px] font-semibold ${good ? 'text-good' : 'text-bad'}`}>
            {up ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
            {Math.abs(Math.round(change * 100))}%
          </span>
        )}
      </div>
      <p className="mt-1.5 text-[12.5px] text-ink-3">{hint}</p>
    </div>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle: string; right?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 px-6 pt-6 pb-5 lg:px-8">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">{title}</h1>
        <p className="mt-0.5 text-[13.5px] text-ink-3">{subtitle}</p>
      </div>
      {right}
    </header>
  );
}

/** Aviso honesto nos prints: os dados são de demonstração. */
export function DemoBadge() {
  return <Pill tone="warn">Dados de demonstração</Pill>;
}
