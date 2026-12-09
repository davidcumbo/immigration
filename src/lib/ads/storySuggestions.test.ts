import { describe, expect, it } from 'vitest';
import { interleaveStorySuggestionSlides } from './storySuggestions';
import type { StorySlide } from './storiesPlan';
import type { SuggestedPerson } from '../peopleSuggestions';
import type { SuggestedCommunity } from '../communitySuggestions';

function people(n: number): SuggestedPerson[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa${String(i).padStart(2, '0')}`,
    name: `Person ${i}`,
    avatarUrl: '',
    reason: 'same_city' as const,
    proofCount: 0,
    proofAvatars: [],
  }));
}

function communities(n: number): SuggestedCommunity[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb${String(i).padStart(2, '0')}`,
    name: `Group ${i}`,
    description: '',
    members: 10,
    reason: 'country' as const,
    bannerUrl: undefined,
    flag: '',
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

describe('interleaveStorySuggestionSlides', () => {
  it('places people then communities only at author seams', () => {
    const tray = [
      story('a', 1), story('a', 2),
      story('b', 1),
      story('c', 1), story('c', 2),
      story('d', 1),
    ];
    const slides = interleaveStorySuggestionSlides(tray, people(8), communities(8), {
      everyGroups: 2,
      peoplePerRail: 4,
      communitiesPerRail: 4,
    });
    expect(slides.map((s) => s.kind)).toEqual([
      'story', 'story', // a
      'story', // b → seam 2 → people
      'people',
      'story', 'story', // c
      'story', // d → seam 2 → communities
      'communities',
    ]);
  });

  it('rotates topics into the same author seams', () => {
    const tray = [
      story('a', 1),
      story('b', 1),
      story('c', 1),
      story('d', 1),
      story('e', 1),
      story('f', 1),
    ];
    const topicRows = [{
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      name: 'Tema',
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
    }];
    const slides = interleaveStorySuggestionSlides(tray, people(4), [], {
      everyGroups: 2,
      peoplePerRail: 4,
      topics: topicRows,
    });
    expect(slides.map((s) => s.kind)).toEqual([
      'story', 'story', 'people',
      'story', 'story', 'topic',
      'story', 'story',
    ]);
  });

  it('sits after an ad that already owns the seam', () => {
    const tray = [story('a', 1), story('b', 1), ad('x'), story('c', 1)];
    const slides = interleaveStorySuggestionSlides(tray, people(4), [], { everyGroups: 2 });
    expect(slides.map((s) => s.kind)).toEqual(['story', 'story', 'ad', 'people', 'story']);
  });

  it('defaults to one person id per story people slide', () => {
    const tray = [story('a', 1), story('b', 1), story('c', 1), story('d', 1)];
    const roster = people(4);
    const slides = interleaveStorySuggestionSlides(tray, roster, [], { everyGroups: 2 });
    const peopleSlides = slides.filter((s) => s.kind === 'people');
    expect(peopleSlides).toHaveLength(2);
    for (const slide of peopleSlides) {
      expect(slide.kind).toBe('people');
      if (slide.kind === 'people') expect(slide.ids).toHaveLength(1);
    }
    expect(peopleSlides[0]).toMatchObject({ kind: 'people', ids: [roster[0].id] });
    expect(peopleSlides[1]).toMatchObject({ kind: 'people', ids: [roster[1].id] });
  });

  it('respects onlyAfterStoryId so the current page does not shift', () => {
    const tray = [story('a', 1), story('b', 1), story('c', 1), story('d', 1)];
    const slides = interleaveStorySuggestionSlides(tray, people(8), [], {
      everyGroups: 1,
      onlyAfterStoryId: 'c-1',
    });
    expect(slides.map((s) => s.kind)).toEqual([
      'story', // a
      'story', // b — before gate, no insert
      'story', // c — gate
      'people',
      'story', // d
      'people',
    ]);
  });
});
