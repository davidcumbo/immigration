import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Inbox, ShieldAlert } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { Skeleton } from '../ui/Skeleton';
import { UiEmptyState } from '../ui/Surface';
import { CommunityError } from '../../lib/communityClient';
import type { CommunityRole } from '../../lib/communityPermissions';
import '../ui/listRows.css';
import './community.css';

// Shared presentation pieces for Community Management, in the platform's list language (Settings,
// src/components/ui/listRows.css): a section is a bold heading over ONE card, an item is a row of that
// card (a person, an event, a case), a figure is a row with its value on the right, and a form is
// label-left/control-right rows. Nothing here draws a card inside a card.
//
// The same components render in the staff console (admin Liderança tab) and on the public
// /community-management page, so every rule is a class both bundles carry — never a rule that needs
// `.ui-page` around it.
//
// All values rendered here are treated as plain text — React escapes them, and nothing in this
// module uses dangerouslySetInnerHTML, so a member name or an incident description containing
// markup is displayed literally.

/**
 * A section, as Settings and the reference "O teu painel" draw one: a bold heading, optionally a quiet value or a
 * blue link at its end (`right`), then ONE card of rows. `toolbar` (a filter row) sits between the two. `icon` is
 * still accepted - InPersonCommunityPage passes one - but no icon is drawn beside a heading.
 */
export function SectionCard({
  title,
  right,
  toolbar,
  children,
  className,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="ui-list-heading-row">
        <h2 className="ui-list-heading min-w-0">{title}</h2>
        {right}
      </div>
      {toolbar && <div className="mb-3">{toolbar}</div>}
      <div className="ui-card">{children}</div>
    </section>
  );
}

/** A quiet value at the end of a section's heading (a count), where the reference puts "24/09 – 23/10". */
export function HeadingValue({ children }: { children: React.ReactNode }) {
  return <span className="ui-list-value--quiet mx-1 mb-2.5">{children}</span>;
}

/** What a list with nothing in it says, inside its card. */
export function EmptyState({ message }: { message: string }) {
  return (
    <div className="cm-empty">
      <Inbox size={28} aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}

export function ForbiddenState({ title, message }: { title: string; message: string }) {
  return <UiEmptyState icon={<ShieldAlert size={26} />} title={title} desc={message} />;
}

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
        'ui-chip ui-chip--sm cm-chip',
        tone === 'accent' && 'ui-chip--accent',
        tone === 'danger' && 'cm-chip--danger',
        tone === 'neutral' && 'cm-chip--strong',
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

/** The round picture at the start of a person's row. */
export function PersonLead({ url }: { url?: string | null }) {
  return (
    <span className="ui-row-thumb ui-row-thumb--round shrink-0">
      <Avatar src={url} className="h-full w-full" iconClassName="h-5 w-5" />
    </span>
  );
}

/**
 * One item of a card's list, as a phone's settings draw it: a lead, a title, hint lines, and at the
 * end a value or a chevron. With `to` or `onClick` the whole row is the control (a chevron says so); with
 * neither it is a plain row, and `actions` (approve, reject…) sit under its words.
 */
export function ListRow({
  lead,
  title,
  hints = [],
  badges,
  trailing,
  actions,
  to,
  onClick,
  muted,
}: {
  lead?: React.ReactNode;
  title: React.ReactNode;
  hints?: (React.ReactNode | false | null | undefined)[];
  /** Status chips under the hints — a row's words keep the whole line, the chips wrap under them. */
  badges?: React.ReactNode;
  trailing?: React.ReactNode;
  actions?: React.ReactNode;
  to?: string;
  onClick?: () => void;
  muted?: boolean;
}) {
  const body = (
    <>
      {lead}
      <span className={cn('ui-list-main', muted && 'opacity-60')}>
        <span className="ui-list-title">{title}</span>
        {hints.filter(Boolean).map((hint, index) => <span key={index} className="ui-list-desc">{hint}</span>)}
        {badges && <span className="cm-badges">{badges}</span>}
        {actions && <span className="cm-actions">{actions}</span>}
      </span>
      {trailing && <span className="ui-list-value ui-list-value--quiet">{trailing}</span>}
      {(to || onClick) && <ChevronRight className="ui-list-chevron" aria-hidden="true" />}
    </>
  );
  if (to) return <Link to={to} className="ui-list-row">{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className="ui-list-row">{body}</button>;
  return <div className="ui-list-row">{body}</div>;
}

/** Figures as rows: the name on the left, the number (and a chevron when the row opens its screen) on the right. */
export function FactRows({
  rows,
}: {
  rows: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; accent?: boolean; onOpen?: () => void }[];
}) {
  return (
    <>
      {rows.map((row, index) => (
        <ListRow
          key={index}
          title={row.label}
          hints={[row.hint]}
          trailing={<span className={cn('ui-list-value', row.accent && 'text-accent')}>{row.value}</span>}
          onClick={row.onOpen}
        />
      ))}
    </>
  );
}

/** The rows a card shows while its list is on the way — the same lead, title and hint as the real ones. */
export function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="ui-list-row">
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
          <span className="ui-list-main">
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-3 w-28 max-w-full" />
          </span>
        </div>
      ))}
    </div>
  );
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

  return (
    <div className="cm-pager">
      <span className="ui-row-desc">{labels.range(from, to, total)}</span>
      <div>
        <button
          type="button"
          className="ui-pill disabled:opacity-40"
          disabled={offset === 0}
          onClick={() => onChange(Math.max(offset - limit, 0))}
        >
          {labels.previous}
        </button>
        <button
          type="button"
          className="ui-pill disabled:opacity-40"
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

export const primaryButtonClass = 'ui-pill ui-pill--primary';

export const secondaryButtonClass = 'ui-pill';

export const dangerButtonClass = 'ui-pill ui-pill--danger';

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
