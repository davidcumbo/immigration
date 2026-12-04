import React from 'react';
import { BookOpen } from 'lucide-react';
import { Avatar } from './Avatar';
import type { MentionCandidate } from '../lib/commentMentions';
import type { BlogMentionCandidate } from '../lib/blogMentions';
import { mediaSrc } from '../lib/platform';
import { cn } from '../lib/utils';

export type MentionSuggestItem =
  | { kind: 'person'; person: MentionCandidate }
  | { kind: 'article'; article: BlogMentionCandidate };

/**
 * Compact mention picker for people (@) and blog articles (&).
 * Renders in normal flow so the sheet's overflow clip cannot hide it.
 * `tone="blog"` keeps the card green (article-only composers: DMs, stories, Shorts).
 */
export function MentionSuggest({
  open,
  items,
  activeIndex,
  onPick,
  label,
  emptyLabel,
  tone = 'default',
}: {
  open: boolean;
  items: MentionSuggestItem[];
  activeIndex: number;
  onPick: (item: MentionSuggestItem) => void;
  label: string;
  emptyLabel: string;
  tone?: 'default' | 'blog';
}) {
  if (!open) return null;
  const blogTone = tone === 'blog';
  const shell = cn(
    'mb-2 max-h-48 overflow-y-auto rounded-[var(--ui-radius)] bg-surface-2 py-1 shadow-lg',
    blogTone ? 'border border-[color:var(--color-blog-mention)]' : 'border border-border',
  );
  if (items.length === 0) {
    return (
      <div
        role="status"
        className={cn(
          'mb-2 rounded-[var(--ui-radius)] bg-surface-2 px-3 py-2 text-xs',
          blogTone
            ? 'border border-[color:var(--color-blog-mention)] text-blog-mention'
            : 'border border-border text-muted-foreground',
        )}
      >
        {emptyLabel}
      </div>
    );
  }
  return (
    <ul role="listbox" aria-label={label} className={shell}>
      {items.map((item, index) => (
        <li
          key={item.kind === 'person' ? `p-${item.person.id}` : `a-${item.article.id}`}
          role="option"
          aria-selected={index === activeIndex}
        >
          <button
            type="button"
            className={cn(
              'flex w-full items-center gap-2 px-3 py-2 text-left transition-colors',
              index === activeIndex ? 'bg-foreground/10' : 'hover:bg-foreground/5',
            )}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(item);
            }}
          >
            {item.kind === 'person' ? (
              <>
                <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-border bg-surface">
                  <Avatar src={item.person.avatarUrl} userId={item.person.id} className="h-full w-full" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-foreground">
                    {item.person.fullName}
                  </span>
                  <span className="block truncate text-xs text-mention">@{item.person.username}</span>
                </span>
              </>
            ) : (
              <>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[color:var(--color-blog-mention)] bg-surface text-blog-mention">
                  {item.article.coverImage ? (
                    <img src={mediaSrc(item.article.coverImage)} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <BookOpen className="h-3.5 w-3.5" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-bold leading-snug text-blog-mention">
                    {item.article.title}
                  </span>
                  <span className="mt-0.5 block break-all text-xs text-blog-mention">&{item.article.token}</span>
                </span>
              </>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
