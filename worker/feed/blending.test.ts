import { describe, expect, it } from 'vitest';
import { BLEND_PATTERN, blendFeedPage } from './blending';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('blendFeedPage', () => {
  it('puts the story tray first, then follows the home/fyp/ad/short pattern', () => {
    const page = blendFeedPage({
      storyIds: [id(1), id(2)],
      homeIds: [id(10), id(11), id(12), id(13), id(14)],
      fypIds: [id(20), id(21)],
      shortIds: [id(30), id(31)],
      adIds: [id(40)],
      pageSize: 10,
    });
    expect(page[0]).toEqual({ kind: 'story_tray', storyIds: [id(1), id(2)] });
    const rest = page.slice(1);
    expect(rest).toHaveLength(10);
    expect(rest.map((item, index) => (item.kind === 'story_tray' ? null : [BLEND_PATTERN[index], item.kind]))
      .every((pair) => pair && pair[0] === pair[1])).toBe(true);
  });

  it('fills from FYP + fallback when home is empty (cold start)', () => {
    const page = blendFeedPage({
      homeIds: [],
      fypIds: [id(20), id(21), id(22)],
      shortIds: [id(30)],
      adIds: [],
      fallbackIds: [id(90), id(91)],
      pageSize: 5,
    });
    const kinds = page.map((item) => item.kind);
    expect(kinds).not.toContain('story_tray');
    expect(page.some((item) => item.kind === 'fyp' || item.kind === 'home')).toBe(true);
    expect(page.length).toBeGreaterThan(0);
  });

  it('never duplicates an id on the page', () => {
    const page = blendFeedPage({
      homeIds: [id(10), id(10), id(11)],
      fypIds: [id(10), id(20)],
      shortIds: [id(11)],
      adIds: [id(40)],
      pageSize: 10,
    });
    const ids = page.filter((item) => item.kind !== 'story_tray').map((item) => ('id' in item ? item.id : ''));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
