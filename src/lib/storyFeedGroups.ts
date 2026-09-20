export interface FeedStory {
  id: string;
  user_id: string;
  created_at: string;
  [key: string]: unknown;
}

export interface StoryAuthorGroup<T extends FeedStory> {
  userId: string;
  stories: T[];
  timestamp: string;
}

/** Builds one newest-first story sequence per author, without duplicate stories. */
export function groupStoriesByAuthor<T extends FeedStory>(stories: readonly T[]): StoryAuthorGroup<T>[] {
  const byAuthor = new Map<string, Map<string, T>>();

  for (const story of stories) {
    if (!story?.id || !story.user_id) continue;
    const authorStories = byAuthor.get(story.user_id) ?? new Map<string, T>();
    if (!authorStories.has(story.id)) authorStories.set(story.id, story);
    byAuthor.set(story.user_id, authorStories);
  }

  return Array.from(byAuthor, ([userId, authorStories]) => {
    const ordered = Array.from(authorStories.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    return { userId, stories: ordered, timestamp: ordered[0]?.created_at ?? '' };
  }).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

export interface StoryFeedItem<T extends FeedStory = FeedStory> {
  type?: string;
  posts?: T[];
  [key: string]: unknown;
}

/**
 * Ranks story rows by the platform's story recommendations and spaces them
 * through the ordinary feed instead of stacking every author back-to-back.
 */
export function interleaveStoryGroups<T extends StoryFeedItem>(
  items: readonly T[],
  recommendedStoryIds: readonly string[],
  firstSlot = 2,
  spacing = 4,
): T[] {
  const storyRows = items.filter((item) => item.type === 'turismo_group' && item.posts?.length);
  const ordinaryItems = items.filter((item) => item.type !== 'turismo_group');
  if (storyRows.length === 0) return [...items];

  let orderedRows = storyRows;
  if (recommendedStoryIds.length > 0) {
    const rank = new Map(recommendedStoryIds.map((id, index) => [id, index]));
    const ranked = storyRows
      .map((row) => ({
        row,
        rank: Math.min(...(row.posts || []).map((story) => rank.get(story.id) ?? Number.MAX_SAFE_INTEGER)),
      }))
      .sort((a, b) => a.rank - b.rank)
      .map((entry) => entry.row);
    orderedRows = ranked;
  }

  const result = [...ordinaryItems];
  orderedRows.forEach((row, index) => {
    result.splice(Math.min(firstSlot + index * spacing, result.length), 0, row);
  });
  return result;
}
