// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { markStorySeen, pickHomeStory, ringStateForStoryIds, seenStoryIds } from './storySeen';

const story = (id: string, created_at: string) => ({ id, created_at });

describe('the story the Home strip opens on', () => {
  const stories = [
    story('a', '2026-10-08T10:00:00Z'),
    story('b', '2026-10-08T12:00:00Z'),
    story('c', '2026-10-08T11:00:00Z'),
  ];

  it('is the newest story not seen yet', () => {
    expect(pickHomeStory(stories, new Set())).toBe('b');
    expect(pickHomeStory(stories, new Set(['b']))).toBe('c');
  });

  it('is the newest of all once every story has been seen', () => {
    expect(pickHomeStory(stories, new Set(['a', 'b', 'c']))).toBe('b');
  });

  it('does not depend on the order the stories arrive in, and tolerates a bad date', () => {
    expect(pickHomeStory([...stories].reverse(), new Set())).toBe('b');
    expect(pickHomeStory([story('x', 'not a date'), story('y', '2026-10-08T09:00:00Z')], new Set())).toBe('y');
    expect(pickHomeStory([], new Set())).toBeUndefined();
  });
});

describe('live-story ring state', () => {
  it('is absent when the author has no live story', () => {
    expect(ringStateForStoryIds([], new Set())).toBe('none');
    expect(ringStateForStoryIds(null, new Set())).toBe('none');
    expect(ringStateForStoryIds(undefined, new Set())).toBe('none');
  });

  it('stays colourful until every live story was opened on this device', () => {
    const ids = ['s1', 's2', 's3'];
    expect(ringStateForStoryIds(ids, new Set())).toBe('unseen');
    expect(ringStateForStoryIds(ids, new Set(['s1']))).toBe('unseen');
    expect(ringStateForStoryIds(ids, new Set(['s1', 's2']))).toBe('unseen');
    expect(ringStateForStoryIds(ids, new Set(['s1', 's2', 's3']))).toBe('seen');
  });
});

describe('the seen-stories store', () => {
  beforeEach(() => window.localStorage.clear());

  it('remembers what this device opened', () => {
    markStorySeen('s1');
    markStorySeen('s2');
    expect([...seenStoryIds()].sort()).toEqual(['s1', 's2']);
  });

  it('ignores a corrupted or foreign value instead of throwing', () => {
    window.localStorage.setItem('himmih.stories.seen.v1', '{not json');
    expect(seenStoryIds().size).toBe(0);
    window.localStorage.setItem('himmih.stories.seen.v1', JSON.stringify(['s1']));
    expect(seenStoryIds().size).toBe(0);
    window.localStorage.setItem('himmih.stories.seen.v1', JSON.stringify({ s1: 'yesterday' }));
    expect(seenStoryIds().size).toBe(0);
    markStorySeen('s3');
    expect([...seenStoryIds()]).toEqual(['s3']);
  });

  it('forgets stories older than any story can live', () => {
    window.localStorage.setItem('himmih.stories.seen.v1', JSON.stringify({ old: Date.now() - 4 * 24 * 3600 * 1000 }));
    expect(seenStoryIds().has('old')).toBe(false);
  });
});
