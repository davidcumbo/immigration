import React from 'react';
import { Avatar } from './Avatar';
import type { MentionCandidate } from '../lib/commentMentions';
import { cn } from '../lib/utils';

/**
 * Compact @mention picker. Parent owns the candidate list (local graph only).
 * Renders in normal flow (not absolute) so the sheet's overflow clip cannot hide it.
 */
export function MentionSuggest({
  open,
  items,
  activeIndex,
  onPick,
  label,
  emptyLabel,
}: {
  open: boolean;
  items: MentionCandidate[];
  activeIndex: number;
  onPick: (item: MentionCandidate) => void;
  label: string;
  emptyLabel: string;
}) {
  if (!open) return null;
  if (items.length === 0) {
    return (
      <div
        role="status"
        className="mb-2 rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3 py-2 text-xs text-muted-foreground"
      >
        {emptyLabel}
      </div>
    );
  }
  return (
    <ul
      role="listbox"
      aria-label={label}
      className="mb-2 max-h-48 overflow-y-auto rounded-[var(--ui-radius)] border border-border bg-surface-2 py-1 shadow-lg"
    >
      {items.map((item, index) => (
        <li key={item.id} role="option" aria-selected={index === activeIndex}>
          <button
            type="button"
            className={cn(
              'flex w-full items-center gap-2 px-3 py-2 text-left transition-colors',
              index === activeIndex ? 'bg-foreground/10' : 'hover:bg-foreground/5',
            )}
            onMouseDown={(e) => {
              // Keep focus on the input; click would blur and close the picker.
              e.preventDefault();
              onPick(item);
            }}
          >
            <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-border bg-surface">
              <Avatar src={item.avatarUrl} className="h-full w-full" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-foreground">{item.fullName}</span>
              <span className="block truncate text-xs text-muted-foreground">@{item.username}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
