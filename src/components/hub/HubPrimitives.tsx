import React from 'react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/Skeleton';

// Shared building blocks for the Professional Hub.
//
// These keep the platform's tokens (bg-surface / border-border / text-accent,
// rounded-sm, flat surfaces) but run tighter than the marketing-style pages:
// this is a workspace someone keeps open, so padding is p-3/p-4 rather than
// p-8 and sections stack on gap-6 rather than mb-20.

export function SectionHeading({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description && (
          <p className="text-sm font-semibold text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      {right && <div className="flex items-center gap-2 shrink-0">{right}</div>}
    </div>
  );
}

export function MetricCard({
  icon,
  label,
  value,
  hint,
  onClick,
  loading,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  hint?: string;
  onClick?: () => void;
  loading?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2 mb-2 text-accent">
        {icon}
        <span className="text-xs font-bold text-muted-foreground truncate">{label}</span>
      </div>
      {loading ? (
        <Skeleton className="h-8 w-16" />
      ) : (
        // Steps down on very narrow phones so a 4-digit figure never pushes the
        // card wider than its grid column.
        <div className="text-2xl sm:text-3xl font-semibold text-foreground leading-none tabular-nums break-words">
          {value}
        </div>
      )}
      {hint && <div className="text-xs font-bold text-muted-foreground mt-1.5 line-clamp-2">{hint}</div>}
    </>
  );

  const shared = 'bg-surface border border-border rounded-sm p-3 sm:p-4 text-left w-full min-w-0';

  // A card that filters a section is a real control, so it is a button with a
  // focus ring. A card that only reports a number stays a div -- a button that
  // does nothing is worse than no button.
  if (!onClick) {
    return <div className={shared}>{body}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        shared,
        'transition-colors hover:border-accent/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
      )}
    >
      {body}
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  action?: React.ReactNode;
}) {
  // Compact by design: an empty list should not open a canyon in the layout.
  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3 rounded-sm border border-dashed border-border bg-surface px-3 sm:px-4 py-4">
      {icon && <span className="text-muted-foreground shrink-0">{icon}</span>}
      <p className="text-sm font-semibold text-muted-foreground min-w-0 flex-1">{title}</p>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function HubCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('bg-surface border border-border rounded-sm', className)}>{children}</div>
  );
}

export function StatusBadge({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: 'accent' | 'neutral';
  icon?: React.ReactNode;
}) {
  // Status is carried by the text label, never by colour alone.
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-bold',
        tone === 'accent'
          ? 'bg-accent/10 text-accent border-accent/20'
          : 'bg-surface-2 text-muted-foreground border-border',
      )}
    >
      {icon}
      {label}
    </span>
  );
}

export function HubButton({
  children,
  onClick,
  variant = 'secondary',
  type = 'button',
  disabled,
  className,
  title,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary';
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm border text-xs font-semibold transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        variant === 'primary'
          ? 'bg-accent text-accent-foreground border-accent hover:opacity-90'
          : 'bg-surface text-foreground border-border hover:bg-surface-2',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function RowSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 p-3">
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-4 w-12" />
        </div>
      ))}
    </div>
  );
}

export function MetricSkeletons({ count = 4 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="bg-surface border border-border rounded-sm p-3 sm:p-4">
          <Skeleton className="h-3 w-20 mb-3" />
          <Skeleton className="h-8 w-14" />
        </div>
      ))}
    </>
  );
}
