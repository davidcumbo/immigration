import React from 'react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/Skeleton';

// Shared building blocks for the Professional Hub and the wallet.
//
// They are the surface language (src/components/ui/surface.css) in the shapes this
// workspace needs — the same card, section title, pill and chip /profile/edit uses,
// so a hub section and a settings section read as the same product. Converting them
// here rather than in each screen is what carries the Hub's ten sections at once.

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
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="ui-section-label">{title}</h2>
        {description && <p className="ui-row-desc mb-2">{description}</p>}
      </div>
      {right && <div className="flex items-center gap-2 shrink-0 self-center">{right}</div>}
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

  const shared = 'ui-card ui-card--flush p-3 sm:p-4 text-left w-full min-w-0';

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
    <div className="ui-card ui-card--flush flex flex-wrap items-center gap-2 sm:gap-3 border-dashed px-3 sm:px-4 py-4">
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
    <div className={cn('ui-card ui-card--flush', className)}>{children}</div>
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
        'ui-chip ui-chip--sm',
        tone === 'accent' && 'ui-chip--accent',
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
        'ui-pill transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none',
        variant === 'primary' && 'ui-pill--primary',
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
        <div key={i} className="ui-card ui-card--flush p-3 sm:p-4">
          <Skeleton className="h-3 w-20 mb-3" />
          <Skeleton className="h-8 w-14" />
        </div>
      ))}
    </>
  );
}
