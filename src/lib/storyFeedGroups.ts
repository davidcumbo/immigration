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
 * Places author rows at the delivery positions produced by the story recommender.
 * Adjacent recommendation ranks may intentionally produce adjacent author rows.
 */
export function interleaveStoryGroups<T extends StoryFeedItem>(
  items: readonly T[],
  recommendedStoryIds: readonly string[],
  firstSlot = 2,
): T[] {
  const storyRows = items.filter((item) => item.type === 'turismo_group' && item.posts?.length);
  if (storyRows.length === 0 || recommendedStoryIds.length === 0) return [...items];

  const ordinaryItems = items.filter((item) => item.type !== 'turismo_group');
  const rank = new Map(recommendedStoryIds.map((id, index) => [id, index]));
  const rankedRows = storyRows
    .map((row, originalIndex) => ({
      row,
      originalIndex,
      rank: Math.min(...(row.posts || []).map((story) => rank.get(story.id) ?? Number.MAX_SAFE_INTEGER)),
    }))
    .sort((a, b) => a.rank - b.rank || a.originalIndex - b.originalIndex);

  // A story author's first recommended position becomes its feed delivery slot.
  // Adjacent ranks intentionally stay adjacent, while gaps in the recommendation
  // response leave ordinary feed items between the author rows.
  let nextFallbackRank = recommendedStoryIds.length;
  const result = [...ordinaryItems];
  rankedRows.forEach(({ row, rank: storyRank }) => {
    const deliveryRank = storyRank === Number.MAX_SAFE_INTEGER ? nextFallbackRank++ : storyRank;
    result.splice(Math.min(firstSlot + deliveryRank, result.length), 0, row);
  });
  return result;
}
