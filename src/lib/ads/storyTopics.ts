/**
 * Group-topic slides between story authors in the Stories viewer.
 *
 * Inserted only at author-group boundaries (never mid-author), after any ad that
 * already sits on that seam — so page-turn, cube seams and frozen tray geometry
 * stay intact (story-page-turn-cube lock).
 */

import type { GroupTopicFeedCard } from '../groupTopicFeed';
import type { StorySlide } from './storiesPlan';

interface StoryLike {
  id: string;
  user_id: string;
}

export type StoryTopicSlide = {
  kind: 'topic';
  key: string;
  topic: GroupTopicFeedCard;
};

export type StoryTraySlide<S extends StoryLike> = StorySlide<S> | StoryTopicSlide;

/** Every N finished authors → one topic (default 2), capped. */
export const STORY_TOPICS_EVERY_GROUPS = 2;
export const STORY_TOPICS_MAX = 4;

/**
 * Append topic slides onto an already-built tray (organic + ads). Pure; does not
 * move existing slides — only inserts after author seams ahead of `onlyAfterStoryId`.
 */
export function interleaveStoryTopicSlides<S extends StoryLike>(
  slides: readonly StorySlide<S>[],
  topics: readonly GroupTopicFeedCard[],
  options: {
    everyGroups?: number;
    maxTopics?: number;
    /** Do not insert before this story id (viewer already reading). */
    onlyAfterStoryId?: string | null;
  } = {},
): StoryTraySlide<S>[] {
  if (!topics.length || slides.length === 0) return [...slides];

  const every = Math.max(1, options.everyGroups ?? STORY_TOPICS_EVERY_GROUPS);
  const maxTopics = Math.max(1, options.maxTopics ?? STORY_TOPICS_MAX);
  const gateId = options.onlyAfterStoryId ?? null;

  let passedGate = !gateId;
  let groupsSinceTopic = 0;
  let used = 0;
  const out: StoryTraySlide<S>[] = [];

  const tryPushTopic = () => {
    if (!passedGate || used >= maxTopics || used >= topics.length) return false;
    if (groupsSinceTopic < every) return false;
    const topic = topics[used];
    out.push({ kind: 'topic', key: `topic:${topic.id}`, topic });
    used += 1;
    groupsSinceTopic = 0;
    return true;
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
      groupsSinceTopic += 1;
      // Ad owns this seam — place the topic after that ad instead.
      if (next?.kind === 'ad') continue;
      tryPushTopic();
      continue;
    }

    if (slide.kind === 'ad') {
      tryPushTopic();
    }
  }

  return out;
}
