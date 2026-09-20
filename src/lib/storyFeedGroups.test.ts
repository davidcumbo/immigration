import { describe, expect, it } from 'vitest';
import { groupStoriesByAuthor, interleaveStoryGroups } from './storyFeedGroups';

describe('groupStoriesByAuthor', () => {
  it('keeps every author in a separate newest-first sequence', () => {
    const groups = groupStoriesByAuthor([
      { id: 'a-old', user_id: 'a', created_at: '2026-09-20T08:00:00Z' },
      { id: 'b-new', user_id: 'b', created_at: '2026-09-20T11:00:00Z' },
      { id: 'a-new', user_id: 'a', created_at: '2026-09-20T10:00:00Z' },
    ]);

    expect(groups.map((group) => group.userId)).toEqual(['b', 'a']);
    expect(groups.find((group) => group.userId === 'a')?.stories.map((story) => story.id))
      .toEqual(['a-new', 'a-old']);
  });

  it('deduplicates overlapping persisted pages', () => {
    const story = { id: 'same', user_id: 'a', created_at: '2026-09-20T10:00:00Z' };
    expect(groupStoriesByAuthor([story, { ...story }])[0].stories).toHaveLength(1);
  });
});

describe('interleaveStoryGroups', () => {
  const storyRow = (user: string, story: string) => ({
    id: 'row-' + user,
    type: 'turismo_group',
    posts: [{ id: story, user_id: user, created_at: '2026-09-20T10:00:00Z' }],
  });

  it('uses story recommendations and separates author rows among feed items', () => {
    const items = [
      storyRow('a', 'story-a'),
      storyRow('b', 'story-b'),
      ...Array.from({ length: 8 }, (_, index) => ({ id: 'post-' + index, type: 'post' })),
    ];
    const result = interleaveStoryGroups(items, ['story-b', 'story-a']);
    const storyIndexes = result
      .map((item, index) => item.type === 'turismo_group' ? index : -1)
      .filter((index) => index >= 0);

    expect(((result[storyIndexes[0]] as ReturnType<typeof storyRow>).posts || [])[0].id).toBe('story-b');
    expect(storyIndexes).toEqual([2, 6]);
  });

  it('keeps unranked active authors after recommended authors', () => {
    const result = interleaveStoryGroups([
      storyRow('a', 'story-a'),
      storyRow('b', 'story-b'),
      { id: 'post-1', type: 'post' },
      { id: 'post-2', type: 'post' },
      { id: 'post-3', type: 'post' },
    ], ['story-b']);
    expect(result.filter((item) => item.type === 'turismo_group').map((item) => item.id))
      .toEqual(['row-b', 'row-a']);
  });
  it('keeps chronological row order as a spaced fallback without recommendations', () => {
    const result = interleaveStoryGroups([
      storyRow('a', 'story-a'),
      storyRow('b', 'story-b'),
      { id: 'post-1', type: 'post' },
      { id: 'post-2', type: 'post' },
      { id: 'post-3', type: 'post' },
    ], []);
    expect(result.filter((item) => item.type === 'turismo_group').map((item) => item.id))
      .toEqual(['row-a', 'row-b']);
  });
});
