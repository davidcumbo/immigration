/**
 * Shared &/@ article mention picker for plain-text composers
 * (DMs, story caption, Short caption — same UX as comments, articles only).
 */

import { useCallback, useRef, useState } from 'react';
import type { MentionSuggestItem } from '../components/MentionSuggest';
import {
  applyBlogMentionAtCaret,
  blogMentionQueryAtCaret,
  searchBlogMentionCandidates,
  type BlogMentionCandidate,
} from '../lib/blogMentions';
import { mentionQueryAtCaret } from '../lib/commentMentions';

export function useArticleMentionComposer() {
  const [items, setItems] = useState<MentionSuggestItem[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const cacheRef = useRef<Map<string, BlogMentionCandidate>>(new Map());
  const serialRef = useRef(0);

  const clear = useCallback(() => {
    setOpen(false);
    setItems([]);
    setActiveIndex(0);
  }, []);

  const refresh = useCallback((text: string, caret: number) => {
    const at = mentionQueryAtCaret(text, caret);
    const amp = blogMentionQueryAtCaret(text, caret);
    if (!at && !amp) {
      clear();
      return;
    }
    const query = (amp?.query ?? at?.query ?? '').trim();
    setOpen(true);
    setActiveIndex(0);
    const serial = ++serialRef.current;
    if (query.length < 2) {
      setItems([]);
      return;
    }
    void searchBlogMentionCandidates(query).then((rows) => {
      if (serial !== serialRef.current) return;
      for (const row of rows) cacheRef.current.set(row.token.toLowerCase(), row);
      setItems(rows.map((article) => ({ kind: 'article' as const, article })));
    });
  }, [clear]);

  const applyPick = useCallback(
    (item: MentionSuggestItem, text: string, caret: number) => {
      if (item.kind !== 'article') return { text, caret };
      cacheRef.current.set(item.article.token.toLowerCase(), item.article);
      const next = applyBlogMentionAtCaret(text, caret, item.article.token);
      clear();
      return next;
    },
    [clear],
  );

  const titleBySlug = useCallback(() => {
    const map = new Map<string, string>();
    for (const c of cacheRef.current.values()) map.set(c.token.toLowerCase(), c.title);
    return map;
  }, []);

  return {
    items,
    open,
    activeIndex,
    setActiveIndex,
    refresh,
    clear,
    applyPick,
    cacheRef,
    titleBySlug,
  };
}
