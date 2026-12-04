/**
 * People + community + topic suggestion rails on Search (browse and results).
 *
 * Ranking comes from the Worker (`/api/rec/suggest`, `/api/feed/group-topics` via the
 * shared hooks). Cadence is the same discovery budget / cooldown as Home and Shorts —
 * one account cannot flood the queue.
 *
 * People, communities and themes never show together (owner 2026-12-04): one visit
 * locks one focus, the next visit gets the next kind in the cycle.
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
import { TOPICS_PER_SLOT } from '../lib/groupTopicFeed';

export function SearchDiscoveryRails({ viewerId }: { viewerId: string | undefined }) {
  const railFocus = useSuggestionRailFocus(viewerId);
  const peopleVisit = usePeopleSuggestionFrequency(viewerId, Boolean(viewerId) && railFocus === 'people');
  const communityVisit = useCommunitySuggestionFrequency(viewerId, Boolean(viewerId) && railFocus === 'communities');
  const topicVisit = useTopicSuggestionFrequency(viewerId, Boolean(viewerId) && railFocus === 'topics');
  const people = usePeopleSuggestions(peopleVisit.enabled, 'search');
  const communities = useCommunitySuggestions(communityVisit.enabled, 'search');
  const topics = useGroupTopicFeed(topicVisit.enabled);

  const peopleRail = peopleVisit.enabled ? people.people.slice(0, PEOPLE_PER_RAIL) : [];
  const communityRail = communityVisit.enabled ? communities.communities.slice(0, COMMUNITIES_PER_RAIL) : [];
  const topicRail = topicVisit.enabled ? topics.topics.slice(0, TOPICS_PER_SLOT) : [];

  if (!peopleRail.length && !communityRail.length && !topicRail.length) return null;

  return (
    <div className="flex flex-col gap-3 px-1 pb-3 sm:px-0">
      {peopleRail.length > 0 && (
        <PeopleSuggestions
          people={peopleRail}
          viewerId={viewerId}
          onDismiss={people.dismiss}
          dismissingId={people.dismissingId}
        />
      )}
      {communityRail.length > 0 && (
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
      {topicRail.map((topic) => (
        <GroupTopicFeedCard key={topic.id} topic={topic} viewerId={viewerId} />
      ))}
    </div>
  );
}
