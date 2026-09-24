import type { ReactNode } from 'react';
import { Clock, Loader2, MoreHorizontal } from 'lucide-react';
import { CTA_LABELS, STATUS_LABELS } from './format';
import { mediaUrl } from './api';

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-white">{title}</h1>
        {description && <p className="mt-1 text-sm text-[#818384]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`ads-card ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-[#343536] px-4 py-3 sm:px-5">
          {title && <h2 className="text-sm font-bold text-white">{title}</h2>}
          {actions}
        </header>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="ads-card p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-[#818384]">{label}</p>
      <p className="mt-2 text-2xl font-extrabold text-white">{value}</p>
      {hint && <p className="mt-1 text-xs text-[#818384]">{hint}</p>}
    </div>
  );
}

/**
 * Campaign status. Brand rule: no red, no yellow. Live states are blue; waiting states are
 * neutral with a clock; stopped states are outlined gray. The label always carries meaning,
 * never the color alone.
 */
export function StatusBadge({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? status;
  if (status === 'ACTIVE') {
    return <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#1d9bf0] px-2.5 py-0.5 text-xs font-extrabold text-black">{label}</span>;
  }
  if (status === 'APPROVED' || status === 'LIMITED') {
    return <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#1d9bf0] px-2.5 py-0.5 text-xs font-bold text-[#1d9bf0]">{label}</span>;
  }
  if (status === 'PENDING_REVIEW' || status === 'PENDING_PAYMENT') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#343536] bg-[#202021] px-2.5 py-0.5 text-xs font-bold text-[#d7dadc]">
        <Clock className="h-3 w-3" aria-hidden="true" />{label}
      </span>
    );
  }
  if (status === 'REJECTED' || status === 'SUSPENDED') {
    return <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#d7dadc] px-2.5 py-0.5 text-xs font-bold text-[#d7dadc]">{label}</span>;
  }
  return <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#343536] px-2.5 py-0.5 text-xs font-bold text-[#818384]">{label}</span>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#818384]" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{label}…
    </div>
  );
}

export function Notice({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'info' }) {
  return (
    <div role={tone === 'info' ? 'status' : undefined}
      className={`rounded-lg border px-4 py-3 text-sm ${tone === 'info' ? 'border-[#1d9bf0] text-white' : 'border-[#343536] text-[#d7dadc]'}`}>
      {children}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#d7dadc] px-4 py-3 text-sm text-white">
      <span>{message}</span>
      {onRetry && <button type="button" className="ads-btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <p className="font-bold text-white">{title}</p>
      {body && <p className="max-w-md text-sm text-[#818384]">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="ads-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="ads-hint">{hint}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: ReadonlyArray<{ value: NoInfer<T>; label: string }>; value: T; onChange(value: T): void }) {
  return (
    <div role="tablist" className="mb-5 flex gap-5 overflow-x-auto border-b border-[#343536]">
      {tabs.map((tab) => (
        <button key={tab.value} type="button" role="tab" aria-selected={value === tab.value} className="ads-tab" onClick={() => onChange(tab.value)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export interface PreviewCreative {
  headline: string;
  primary_text?: string | null;
  cta: string;
  destination_host?: string | null;
  media_key?: string | null;
}

/**
 * How the ad renders in the Feed. Every ad is labelled "Sponsored" with the advertiser's name
 * and carries the transparency menu. All advertiser text is rendered as React text nodes
 * (escaped); there is no HTML path for advertiser content anywhere in HIMMIH Ads.
 */
export function AdPreview({ creative, advertiser }: { creative: PreviewCreative; advertiser: string }) {
  const src = mediaUrl(creative.media_key);
  return (
    <article className="overflow-hidden rounded-xl border border-[#343536] bg-[#1a1a1b]" aria-label="Ad preview">
      <header className="flex items-center justify-between px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white">{advertiser}</p>
          <p className="text-xs text-[#818384]">Sponsored · Patrocinado</p>
        </div>
        <span className="text-[#818384]" title="Why am I seeing this? · About this advertiser · Hide ad · Report ad · Ad preferences">
          <MoreHorizontal className="h-5 w-5" aria-label="Ad options" />
        </span>
      </header>
      {creative.primary_text && <p className="whitespace-pre-line px-3 pb-2.5 text-sm text-[#d7dadc]">{creative.primary_text}</p>}
      <div className="aspect-[1.91/1] w-full bg-[#272729]">
        {src ? <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" /> : null}
      </div>
      <footer className="flex items-center justify-between gap-3 px-3 py-3">
        <div className="min-w-0">
          {creative.destination_host && <p className="truncate text-xs uppercase text-[#818384]">{creative.destination_host}</p>}
          <p className="truncate text-sm font-bold text-white">{creative.headline || 'Your headline'}</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#1d9bf0] px-3 py-1.5 text-xs font-extrabold text-black">{CTA_LABELS[creative.cta] ?? 'Learn more'}</span>
      </footer>
    </article>
  );
}

export function BudgetBar({ spent, total }: { spent: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((spent / total) * 100)) : 0;
  return (
    <div className="ads-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Budget spent">
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}
