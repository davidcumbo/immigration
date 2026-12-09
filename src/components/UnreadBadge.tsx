/**
 * Navigation unread badge: a digit when the edge counter is known, otherwise the classic dot.
 * Caps at 99+ so the chip stays compact on the Feed / Navbar.
 */

import { cn } from '../lib/utils';

export function formatUnreadBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count > 99) return '99+';
  return String(Math.floor(count));
}

export function UnreadBadge({
  count,
  showDot,
  className,
}: {
  /** Precomputed total from GET /api/session/unread-count; null/0 → optional boolean dot. */
  count: number | null | undefined;
  /** Lights the classic dot when the counter is still zero / unknown. */
  showDot: boolean;
  className?: string;
}) {
  const n = typeof count === 'number' && Number.isFinite(count) ? Math.floor(count) : null;
  if (n != null && n > 0) {
    return (
      <span
        className={cn(
          'absolute -top-0.5 -right-0.5 min-w-[1.05rem] h-[1.05rem] px-0.5 rounded-full',
          'bg-accent text-[10px] font-black leading-none flex items-center justify-center',
          'border border-surface tabular-nums',
          className,
        )}
        style={{ color: 'var(--color-accent-text, #000)' }}
        aria-hidden
      >
        {formatUnreadBadgeCount(n)}
      </span>
    );
  }
  if (!showDot) return null;
  return (
    <span
      className={cn('absolute top-1 right-1 w-1.5 h-1.5 bg-accent rounded-full border border-surface', className)}
      aria-hidden
    />
  );
}
