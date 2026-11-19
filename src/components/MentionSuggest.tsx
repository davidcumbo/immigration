import React from 'react';
import { Avatar } from './Avatar';
import type { MentionCandidate } from '../lib/commentMentions';
import { cn } from '../lib/utils';

/**
 * Compact @mention picker. Parent owns the candidate list (local graph only).
 */
export function MentionSuggest({
  items,
  activeIndex,
  onPick,
  label,
}: {
  items: MentionCandidate[];
  activeIndex: number;
  onPick: (item: MentionCandidate) => void;
  label: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul
      role="listbox"
      aria-label={label}
      className="absolute bottom-full left-0 right-0 z-20 mb-1 max-h-48 overflow-y-auto rounded-[var(--ui-radius)] border border-border bg-surface-2 py-1 shadow-lg"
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
