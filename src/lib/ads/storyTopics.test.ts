import { describe, expect, it } from 'vitest';
import { interleaveStoryTopicSlides } from './storyTopics';
import type { GroupTopicFeedCard } from '../groupTopicFeed';
import type { StorySlide } from './storiesPlan';

const T1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const T3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function topics(n: number): GroupTopicFeedCard[] {
  const ids = [T1, T2, T3];
  return ids.slice(0, n).map((id, i) => ({
    id,
    name: `Topic ${i}`,
    color: '#1d9bf0',
    group_id: '33333333-3333-4333-8333-333333333333',
    group_name: 'Grupo',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    created_at: new Date().toISOString(),
    is_member: false,
    message_count: 1,
    recent_message_count: 1,
    viral: true,
    participant_avatars: [],
    participant_count: 0,
    group_banner_url: null,
    group_flag: '',
  }));
}

function story(user: string, n: number): StorySlide<{ id: string; user_id: string }> {
  return { kind: 'story', key: `${user}-${n}`, story: { id: `${user}-${n}`, user_id: user } };
}

function ad(id: string): StorySlide<{ id: string; user_id: string }> {
  return {
    kind: 'ad',
    key: `ad:${id}`,
    choice: { unit: { id }, placement: 'STORIES', reasons: [], slotKey: id, preview: false } as never,
  };
}

describe('interleaveStoryTopicSlides', () => {
  it('places topics only at author seams, never mid-author', () => {
    const tray = [
      story('a', 1), story('a', 2),
      story('b', 1),
      story('c', 1), story('c', 2),
      story('d', 1),
    ];
    const slides = interleaveStoryTopicSlides(tray, topics(3), { everyGroups: 2 });
    const kinds = slides.map((s) => s.kind);
    expect(kinds).toEqual([
      'story', 'story', // a
      'story', // b → seam 2 → topic
      'topic',
      'story', 'story', // c
      'story', // d → seam 2 → topic
      'topic',
    ]);
    expect(slides[0].kind).toBe('story');
    expect(slides[1].kind).toBe('story');
  });

  it('sits after an ad that already owns the seam', () => {
    const tray = [
      story('a', 1),
      story('b', 1),
      ad('x'),
      story('c', 1),
    ];
    const slides = interleaveStoryTopicSlides(tray, topics(1), { everyGroups: 2 });
    expect(slides.map((s) => s.kind)).toEqual(['story', 'story', 'ad', 'topic', 'story']);
  });

  it('respects onlyAfterStoryId so the current page does not shift', () => {
    const tray = [
      story('a', 1),
      story('b', 1),
      story('c', 1),
      story('d', 1),
    ];
    const slides = interleaveStoryTopicSlides(tray, topics(2), {
      everyGroups: 2,
      onlyAfterStoryId: 'c-1',
    });
    const beforeC = slides.findIndex((s) => s.kind === 'story' && s.story.id === 'c-1');
    expect(slides.slice(0, beforeC + 1).some((s) => s.kind === 'topic')).toBe(false);
  });
});
