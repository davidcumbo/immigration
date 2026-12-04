/**
 * Related themes / destinations on Search results — chips from live group topics and
 * communities that matched the query, plus recommended topics when the query is thin.
 *
 * Topics come from Worker `GET /api/feed/group-topics` (same cadence as Home). Tapping a
 * theme opens the group chat topic; tapping a community goes to that search result link.
 */

import React, { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Hash } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useGroupTopicFeed } from '../hooks/useGroupTopicFeed';
import { useTopicSuggestionFrequency } from '../hooks/useTopicSuggestionFrequency';
import { useSuggestionRailFocus } from '../hooks/useSuggestionRailFocus';
import { groupTopicChatHref, markGroupTopicFeedSeen, TOPICS_PER_SLOT, type GroupTopicFeedCard } from '../lib/groupTopicFeed';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';
import type { SearchResult } from '../lib/searchClient';
import { recordRecEvent } from '../lib/recommendations/signals';

const RELATED_TOPIC_CAP = 8;
const RELATED_COMMUNITY_CAP = 6;

function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

function topicMatches(topic: GroupTopicFeedCard, tokens: string[]): boolean {
  if (!tokens.length) return false;
  const hay = `${topic.name} ${topic.group_name}`.toLowerCase();
  return tokens.some((token) => hay.includes(token));
}

export function SearchRelatedThemes({
  query,
  communities = [],
}: {
  query: string;
  /** Community hits already in the search answer — shown as related chips. */
  communities?: SearchResult[];
}) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const viewerId = session?.user?.id;
  // Themes never share the search column with people / community rails.
  const railFocus = useSuggestionRailFocus(viewerId);
  const visit = useTopicSuggestionFrequency(viewerId, Boolean(viewerId) && railFocus === 'topics');
  const topics = useGroupTopicFeed(visit.enabled);

  const tokens = useMemo(() => queryTokens(query), [query]);
  const relatedTopics = useMemo(() => {
    if (!visit.enabled) return [] as GroupTopicFeedCard[];
    const pool = topics.topics;
    const matched = pool.filter((topic) => topicMatches(topic, tokens));
    const rest = pool.filter((topic) => !matched.includes(topic));
    // Prefer query-matched themes; fill with recommended so the rail is never empty when topics exist.
    return [...matched, ...rest].slice(0, RELATED_TOPIC_CAP);
  }, [topics.topics, tokens, visit.enabled]);

  // Related community chips stay with the themes visit only — never beside people rails.
  const communityChips = railFocus === 'topics' ? communities.slice(0, RELATED_COMMUNITY_CAP) : [];

  useEffect(() => {
    if (!viewerId || railFocus !== 'topics') return;
    if (!relatedTopics.length && !communityChips.length) return;
    markGroupTopicFeedSeen(viewerId);
    markSuggestionRailShown(viewerId, 'topics');
  }, [viewerId, railFocus, relatedTopics.length, communityChips.length]);

  if (railFocus !== 'topics') return null;
  if (!relatedTopics.length && !communityChips.length) return null;

  return (
    <section className="mb-3 min-w-0" aria-labelledby="search-related-themes-title">
      <div className="mb-2 flex items-center justify-between gap-3 px-1 sm:px-0">
        <h2 id="search-related-themes-title" className="text-base font-bold text-foreground">
          {t('searchRelatedThemes') || 'Temas relacionados'}
        </h2>
      </div>
      <div className="flex gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 sm:px-0 scrollbar-hide">
        {relatedTopics.map((topic) => (
          <Link
            key={`topic-${topic.id}`}
            to={groupTopicChatHref(topic)}
            onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'community', id: topic.group_id }, 'search')}
            className="inline-flex max-w-[12rem] shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-2 text-sm font-bold text-foreground"
          >
            <Hash size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate">{topic.name}</span>
          </Link>
        ))}
        {communityChips.map((community) => (
          <Link
            key={`community-${community.id}`}
            to={community.link}
            onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'community', id: community.id }, 'search')}
            className="inline-flex max-w-[12rem] shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-2 text-sm font-bold text-foreground"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent"
              aria-hidden="true"
            />
            <span className="truncate">{community.title}</span>
          </Link>
        ))}
      </div>
      {relatedTopics.slice(0, TOPICS_PER_SLOT).length > 0 && (
        <p className="mt-2 px-1 text-xs font-semibold text-muted-foreground sm:px-0">
          {t('searchRelatedThemesHint') || 'Temas e comunidades recomendados para a tua pesquisa.'}
        </p>
      )}
    </section>
  );
}
