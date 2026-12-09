/**
 * People / community / topic suggestion slides between story authors.
 *
 * Same seam rules as storyTopics: only at author-group boundaries (never mid-author),
 * after any ad that already owns the seam, and never before the story the viewer is
 * already reading — so page-turn, cube seams and frozen tray geometry stay intact.
 *
 * Ranking for all three kinds is Worker-queued (`/api/rec/suggest`, `/api/feed/group-topics`).
 */

import type { SuggestedPerson } from '../peopleSuggestions';
import { COMMUNITIES_PER_RAIL, type SuggestedCommunity } from '../communitySuggestions';
import type { GroupTopicFeedCard } from '../groupTopicFeed';
import type { StorySlide } from './storiesPlan';

interface StoryLike {
  id: string;
  user_id: string;
}

export type StoryPeopleSlide = {
  kind: 'people';
  key: string;
  ids: string[];
};

export type StoryCommunitiesSlide = {
  kind: 'communities';
  key: string;
  ids: string[];
};

export type StoryTopicSuggestionSlide = {
  kind: 'topic';
  key: string;
  topic: GroupTopicFeedCard;
};

export type StorySuggestionSlide = StoryPeopleSlide | StoryCommunitiesSlide | StoryTopicSuggestionSlide;

export type StoryTrayWithSuggestions<S extends StoryLike> =
  | StorySlide<S>
  | StorySuggestionSlide;

type SuggestionKind = 'people' | 'communities' | 'topic';

/** Every N finished authors → one suggestion rail (default 2), capped per kind. */
export const STORY_SUGGESTIONS_EVERY_GROUPS = 2;
export const STORY_SUGGESTIONS_MAX_PEOPLE = 2;
export const STORY_SUGGESTIONS_MAX_COMMUNITIES = 2;
export const STORY_SUGGESTIONS_MAX_TOPICS = 2;
/** One person card per story people slide (feed / Shorts keep their own denser rails). */
export const STORY_SUGGESTIONS_PEOPLE_PER_RAIL = 1;

/**
 * Append people/community/topic slides onto an already-built tray (organic + ads). Pure;
 * never moves existing slides — only inserts after author seams ahead of the gate.
 */
export function interleaveStorySuggestionSlides<S extends StoryLike>(
  slides: readonly StorySlide<S>[],
  people: readonly SuggestedPerson[],
  communities: readonly SuggestedCommunity[],
  options: {
    everyGroups?: number;
    maxPeople?: number;
    maxCommunities?: number;
    maxTopics?: number;
    peoplePerRail?: number;
    communitiesPerRail?: number;
    topics?: readonly GroupTopicFeedCard[];
    /** Do not insert before this story id (viewer already reading). */
    onlyAfterStoryId?: string | null;
  } = {},
): StoryTrayWithSuggestions<S>[] {
  const topics = options.topics ?? [];
  if ((!people.length && !communities.length && !topics.length) || slides.length === 0) {
    return [...slides];
  }

  const every = Math.max(1, options.everyGroups ?? STORY_SUGGESTIONS_EVERY_GROUPS);
  const maxPeople = Math.max(0, options.maxPeople ?? STORY_SUGGESTIONS_MAX_PEOPLE);
  const maxCommunities = Math.max(0, options.maxCommunities ?? STORY_SUGGESTIONS_MAX_COMMUNITIES);
  const maxTopics = Math.max(0, options.maxTopics ?? STORY_SUGGESTIONS_MAX_TOPICS);
  const peoplePerRail = Math.max(1, options.peoplePerRail ?? STORY_SUGGESTIONS_PEOPLE_PER_RAIL);
  const communitiesPerRail = Math.max(1, options.communitiesPerRail ?? Math.min(COMMUNITIES_PER_RAIL, 4));
  const gateId = options.onlyAfterStoryId ?? null;

  let passedGate = !gateId;
  let groupsSince = 0;
  let peopleUsed = 0;
  let communitiesUsed = 0;
  let topicsUsed = 0;
  const remainingPeople = people.map((person) => person.id);
  const remainingCommunities = communities.map((community) => community.id);
  const remainingTopics = [...topics];
  const rotation: SuggestionKind[] = [];
  if (people.length) rotation.push('people');
  if (communities.length) rotation.push('communities');
  if (topics.length) rotation.push('topic');
  let rotationIndex = 0;
  const out: StoryTrayWithSuggestions<S>[] = [];

  const canPlace = (kind: SuggestionKind) => {
    if (kind === 'people') return peopleUsed < maxPeople && remainingPeople.length > 0;
    if (kind === 'communities') return communitiesUsed < maxCommunities && remainingCommunities.length > 0;
    return topicsUsed < maxTopics && remainingTopics.length > 0;
  };

  const place = (kind: SuggestionKind) => {
    if (kind === 'people') {
      const ids = remainingPeople.splice(0, peoplePerRail);
      out.push({ kind: 'people', key: `people:${ids[0]}:${peopleUsed}`, ids });
      peopleUsed += 1;
      return;
    }
    if (kind === 'communities') {
      const ids = remainingCommunities.splice(0, communitiesPerRail);
      out.push({ kind: 'communities', key: `communities:${ids[0]}:${communitiesUsed}`, ids });
      communitiesUsed += 1;
      return;
    }
    const topic = remainingTopics.shift()!;
    out.push({ kind: 'topic', key: `topic:${topic.id}`, topic });
    topicsUsed += 1;
  };

  const tryPush = () => {
    if (!passedGate || groupsSince < every || !rotation.length) return false;
    for (let attempt = 0; attempt < rotation.length; attempt += 1) {
      const kind = rotation[rotationIndex % rotation.length];
      rotationIndex += 1;
      if (!canPlace(kind)) continue;
      place(kind);
      groupsSince = 0;
      return true;
    }
    return false;
  };

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    out.push(slide);

    if (slide.kind === 'story' && gateId && slide.story.id === gateId) {
      passedGate = true;
    }

    if (slide.kind === 'story') {
      const next = slides[i + 1];
      const groupEnds = !next
        || next.kind !== 'story'
        || next.story.user_id !== slide.story.user_id;
      if (!groupEnds) continue;
      groupsSince += 1;
      if (next?.kind === 'ad') continue;
      tryPush();
      continue;
    }

    if (slide.kind === 'ad') {
      tryPush();
    }
  }

  return out;
}
