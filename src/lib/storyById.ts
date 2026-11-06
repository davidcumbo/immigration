import { supabase } from './supabase';
import type { LightboxStory } from '../components/StoryLightbox';

/**
 * One story, by id — for opening a story that no list on screen holds: a DM's story-reply
 * thumbnail, a map pin's `?post=` link past the pages loaded, the story the creator has just
 * published ("Ver" on the publish tray).
 *
 * `get_turismo_post_by_id` (20260908010000) is the whole rule: signed in only, the story ready
 * (no draft) and not expired, and neither side blocking the other. `null` is any of those — the
 * story is not there for this reader — never an error.
 */
export async function fetchStoryById(id: string): Promise<LightboxStory | null> {
  const { data, error } = await supabase.rpc('get_turismo_post_by_id', { p_post_id: id }).maybeSingle();
  if (error) throw error;
  return data;
}

/** A story published a moment ago that the lookup does not find yet. */
class StoryNotYetVisible extends Error {}

/** How often, and how far apart, a just-published story is looked up again before giving up. */
const JUST_PUBLISHED_RETRIES = 3;
const JUST_PUBLISHED_RETRY_MS = 700;

/**
 * The query that opens one story (components/StoryOpenHost.tsx), shared with the prefetch made the
 * moment a story is published (components/publish/PublishSlot.tsx), so tapping "Ver" finds it held.
 * Only a story the creator has just published is asked again when it comes back empty — a story
 * gone for good (expired, deleted, blocked) is answered once.
 */
export function storyByIdQuery(id: string, { justPublished = false }: { justPublished?: boolean } = {}) {
  return {
    queryKey: ['turismo-story-by-id', id] as const,
    queryFn: async () => {
      const story = await fetchStoryById(id);
      if (!story && justPublished) throw new StoryNotYetVisible(id);
      return story;
    },
    retry: (failures: number, error: unknown) => error instanceof StoryNotYetVisible && failures < JUST_PUBLISHED_RETRIES,
    retryDelay: JUST_PUBLISHED_RETRY_MS,
    staleTime: 60_000,
  };
}
