/**
 * People + community + topic suggestion rails on Search (browse and results).
 *
 * Ranking comes from the Worker (`/api/rec/suggest`, `/api/feed/group-topics` via the
 * shared hooks). Cadence is the same discovery budget / cooldown as Home and Shorts —
 * one account cannot flood the queue. Search shows one suggestion rail at a time and
 * falls back to the next non-empty kind when the preferred rail has no items.
 */

import React from 'react';
import { PeopleSuggestions } from './PeopleSuggestions';
import { CommunitySuggestions } from './CommunitySuggestions';
import { GroupTopicFeedCard } from './GroupTopicFeedCard';
import { usePeopleSuggestions } from '../hooks/usePeopleSuggestions';
import { useCommunitySuggestions } from '../hooks/useCommunitySuggestions';
import { useGroupTopicFeed } from '../hooks/useGroupTopicFeed';
import { usePeopleSuggestionFrequency } from '../hooks/usePeopleSuggestionFrequency';
import { useCommunitySuggestionFrequency } from '../hooks/useCommunitySuggestionFrequency';
import { useTopicSuggestionFrequency } from '../hooks/useTopicSuggestionFrequency';
import { useSuggestionRailFocus } from '../hooks/useSuggestionRailFocus';
import { PEOPLE_PER_RAIL } from '../lib/peopleSuggestions';
import { COMMUNITIES_PER_RAIL } from '../lib/communitySuggestions';
import { GROUP_TOPIC_DISCOVERY_SHELL, TOPICS_PER_SLOT } from '../lib/groupTopicFeed';

export function SearchDiscoveryRails({ viewerId }: { viewerId: string | undefined }) {
  const focus = useSuggestionRailFocus(viewerId);
  const peopleVisit = usePeopleSuggestionFrequency(viewerId, Boolean(viewerId));
  const communityVisit = useCommunitySuggestionFrequency(viewerId, Boolean(viewerId));
  const topicVisit = useTopicSuggestionFrequency(viewerId, Boolean(viewerId));
  const people = usePeopleSuggestions(peopleVisit.enabled, 'search');
  const communities = useCommunitySuggestions(communityVisit.enabled, 'search');
  const topics = useGroupTopicFeed(topicVisit.enabled);

  const peopleRail = peopleVisit.enabled ? people.people.slice(0, PEOPLE_PER_RAIL) : [];
  const communityRail = communityVisit.enabled ? communities.communities.slice(0, COMMUNITIES_PER_RAIL) : [];
  const topicRail = topicVisit.enabled ? topics.topics.slice(0, TOPICS_PER_SLOT) : [];

  if (!peopleRail.length && !communityRail.length && !topicRail.length) return null;

  const visibleRail =
    focus === 'people'
      ? (peopleRail.length ? 'people' : communityRail.length ? 'communities' : topicRail.length ? 'topics' : null)
      : focus === 'communities'
        ? (communityRail.length ? 'communities' : peopleRail.length ? 'people' : topicRail.length ? 'topics' : null)
        : (topicRail.length ? 'topics' : peopleRail.length ? 'people' : communityRail.length ? 'communities' : null);

  return (
    <div className={GROUP_TOPIC_DISCOVERY_SHELL}>
      {visibleRail === 'people' && (
        <PeopleSuggestions
          people={peopleRail}
          viewerId={viewerId}
          onDismiss={people.dismiss}
          dismissingId={people.dismissingId}
        />
      )}
      {visibleRail === 'communities' && (
        <CommunitySuggestions
          communities={communityRail}
          viewerId={viewerId}
          onDismiss={communities.dismiss}
          onJoin={communities.join}
          busy={communities.busy}
          dismissingId={communities.dismissingId}
          joiningId={communities.joiningId}
        />
      )}
      {visibleRail === 'topics' && topicRail.map((topic) => (
        <GroupTopicFeedCard key={topic.id} topic={topic} viewerId={viewerId} />
      ))}
    </div>
  );
}
