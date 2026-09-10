import React from 'react';
import { ShieldAlert, Inbox } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/Skeleton';
import { CommunityError } from '../../lib/communityClient';
import type { CommunityRole } from '../../lib/communityPermissions';

// Shared presentation pieces for Community Management. Everything here follows
// the platform's existing design language: bg-surface / border-border /
// rounded-sm, text-base section titles, text-3xl reserved for numeric stats.
//
// All values rendered here are treated as plain text — React escapes them, and
// nothing in this module uses dangerouslySetInnerHTML, so a member name or an
// incident description containing markup is displayed literally.

export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="bg-surface border border-border rounded-sm p-6 hover:border-accent/30 transition-all">
      <div className="text-3xl font-semibold mb-1 text-foreground">{value}</div>
      <div className="text-muted-foreground text-sm font-semibold">{label}</div>
      {hint && <div className="text-xs font-bold text-muted-foreground/70 mt-2">{hint}</div>}
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="bg-surface border border-border rounded-sm p-6">
      <Skeleton className="h-9 w-16 mb-1" />
      <Skeleton className="h-4 w-24" />
    </div>
  );
}

export function SectionCard({
  title,
  icon,
  right,
  children,
  className,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('bg-surface border border-border rounded-sm overflow-hidden', className)}>
      <div className="p-4 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
        <div className="flex items-center gap-2 min-w-0">
          {icon}
          <h3 className="text-sm font-semibold text-foreground truncate">{title}</h3>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="p-10 flex flex-col items-center gap-3 text-center">
      <Inbox size={28} className="text-muted-foreground" />
      <p className="text-sm font-semibold text-muted-foreground">{message}</p>
    </div>
  );
}

export function ForbiddenState({ title, message }: { title: string; message: string }) {
  return (
    <div className="max-w-lg mx-auto px-4 py-24 text-center">
      <ShieldAlert size={40} className="text-muted-foreground mx-auto mb-4" />
      <h1 className="text-base font-semibold text-foreground mb-2">{title}</h1>
      <p className="text-sm font-semibold text-muted-foreground leading-relaxed">{message}</p>
    </div>
  );
}

const BADGE_BASE =
  'text-xs font-bold px-2 py-1 rounded-sm inline-flex items-center gap-1 border whitespace-nowrap';

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'accent' | 'danger' | 'muted';
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        BADGE_BASE,
        tone === 'accent' && 'bg-accent/10 text-accent border-accent/20',
        tone === 'danger' && 'bg-red-500/10 text-red-500 border-red-500/20',
        tone === 'muted' && 'bg-surface-2 text-muted-foreground border-border',
        tone === 'neutral' && 'bg-surface-2 text-foreground border-border',
      )}
    >
      {children}
    </span>
  );
}

export function RoleBadge({ role, label }: { role: CommunityRole | string; label: string }) {
  const tone =
    role === 'global_admin' || role === 'country_leader' ? 'accent' :
    role === 'city_leader' || role === 'organizer' ? 'neutral' : 'muted';
  return <Badge tone={tone}>{label}</Badge>;
}

/** Table on desktop, stacked cards on mobile — the platform avoids wide
 *  desktop-only tables on small screens. */
export function ResponsiveTable({
  head,
  children,
}: {
  head: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="hidden md:block overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="bg-surface-2/60 text-xs font-semibold text-muted-foreground border-b border-border">
            {head}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

export function MobileList({ children }: { children: React.ReactNode }) {
  return <div className="md:hidden divide-y divide-border">{children}</div>;
}

export function Pagination({
  offset,
  limit,
  total,
  onChange,
  labels,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
  labels: { previous: string; next: string; range: (from: number, to: number, total: number) => string };
}) {
  if (total <= limit) return null;
  const from = offset + 1;
  const to = Math.min(offset + limit, total);
  const button =
    'h-8 px-3 rounded-sm border border-border bg-background text-xs font-semibold text-foreground ' +
    'transition-colors hover:border-muted-foreground disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="flex items-center justify-between gap-3 p-4 border-t border-border">
      <span className="text-xs font-bold text-muted-foreground">{labels.range(from, to, total)}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={button}
          disabled={offset === 0}
          onClick={() => onChange(Math.max(offset - limit, 0))}
        >
          {labels.previous}
        </button>
        <button
          type="button"
          className={button}
          disabled={to >= total}
          onClick={() => onChange(offset + limit)}
        >
          {labels.next}
        </button>
      </div>
    </div>
  );
}

export function formatDate(value: string | null | undefined, locale?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: '2-digit' });
}

export function formatDateTime(value: string | null | undefined, locale?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(locale, {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export function displayName(row: { full_name: string | null; username: string | null }): string {
  return row.full_name?.trim() || row.username?.trim() || '—';
}

/**
 * Formats one amount in one currency.
 *
 * There is deliberately no helper that sums a list of amounts: an event fixes a
 * single currency, but a country-wide view can span several, and adding those
 * together would produce a number that means nothing. Callers render one line
 * per currency instead.
 */
export function formatMoney(amount: number, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
  } catch {
    // An unknown or inactive currency code must still render a truthful number.
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export const primaryButtonClass =
  'flex items-center justify-center gap-2 px-4 py-3 bg-cta text-cta-foreground border border-cta ' +
  'font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-40';

export const secondaryButtonClass =
  'flex items-center justify-center gap-2 px-4 py-2.5 bg-accent/10 hover:bg-accent/20 text-accent ' +
  'border border-accent/20 rounded-sm text-xs font-semibold transition-all disabled:opacity-40';

export const dangerButtonClass =
  'flex items-center justify-center gap-2 px-4 py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 ' +
  'border border-red-500/20 rounded-sm text-xs font-semibold transition-all disabled:opacity-40';

export const fieldClass =
  'w-full rounded-sm border border-border bg-background px-3 py-2.5 text-sm font-semibold text-foreground ' +
  'outline-none transition-colors placeholder:text-muted-foreground hover:border-muted-foreground ' +
  'focus:border-accent focus:ring-1 focus:ring-accent/40';

/**
 * Maps the server's fail-closed error codes onto a user-safe message.
 *
 * The RPCs are written so their messages never carry SQL text, table names,
 * predicates or stack traces — the two codes that can surface raw text ('22023'
 * validation, 'P0002' not-found) only ever raise short authored strings.
 * Everything else collapses to a generic message rather than echoing whatever
 * PostgREST returned.
 */
export function errorMessage(err: unknown, t: (key: string) => string): string {
  if (err instanceof CommunityError) {
    if (err.kind === 'forbidden') return t('cmForbidden');
    if (err.kind === 'rate_limited') return t('cmRateLimited');
    if (err.kind === 'invalid' || err.kind === 'not_found') return err.message;
  }
  return t('cmGenericError');
}

/**
 * A lookup, not string concatenation — 'pending_confirmation' has an
 * underscore, so `cmHelpStage${capitalize(stage)}` would look for a
 * `cmHelpStagePending_confirmation` key that doesn't exist.
 */
export function helpStageLabel(t: (key: string) => string, stage: string): string {
  return {
    received: t('cmHelpStageReceived'),
    resolving: t('cmHelpStageResolving'),
    pending_confirmation: t('cmHelpStagePendingConfirmation'),
    resolved: t('cmHelpStageResolved'),
  }[stage] ?? stage;
}
