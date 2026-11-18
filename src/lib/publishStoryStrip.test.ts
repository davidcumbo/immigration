import { describe, expect, it } from 'vitest';
import {
  keepViewerStoriesInStrip,
  keepViewerStoryIdsInRanking,
  prependStoryToRanking,
  prependStoryToStrip,
  publishedStoryRow,
  replaceStoryInStrip,
} from './publishStoryStrip';

const base = publishedStoryRow({
  id: 'new',
  userId: 'me',
  mediaUrl: 'https://cdn.example/new.jpg',
  fullName: 'Me',
});

describe('publishStoryStrip', () => {
  it('builds a live strip row from the publish job', () => {
    expect(base.id).toBe('new');
    expect(base.user_id).toBe('me');
    expect(base.media_url).toContain('new.jpg');
    expect(base.expires_at).toBeTruthy();
    expect(Date.parse(base.expires_at!) - Date.parse(base.created_at)).toBe(48 * 60 * 60 * 1000);
  });

  it('puts the new story first without duplicating it', () => {
    const older = publishedStoryRow({ id: 'old', userId: 'you', mediaUrl: 'https://cdn.example/old.jpg' });
    const once = prependStoryToStrip([older, base], base, 12);
    expect(once.map((row) => row.id)).toEqual(['new', 'old']);
    expect(prependStoryToStrip(once, base, 12).map((row) => row.id)).toEqual(['new', 'old']);
  });

  it('caps the strip at the Home limit', () => {
    const many = Array.from({ length: 5 }, (_, i) =>
      publishedStoryRow({ id: `s${i}`, userId: 'u', mediaUrl: `https://cdn.example/${i}.jpg` }));
    expect(prependStoryToStrip(many, base, 3).map((row) => row.id)).toEqual(['new', 's0', 's1']);
  });

  it('puts the new id first in the ranking so the draw cannot leave it out', () => {
    const ranked = prependStoryToRanking(
      { surface: 'stories', personalized: true, items: [{ id: 'old', score: 1, reason: 'social' }] },
      'new',
      12,
    );
    expect(ranked.items.map((item) => item.id)).toEqual(['new', 'old']);
    expect(prependStoryToRanking(ranked, 'new', 12).items.map((item) => item.id)).toEqual(['new', 'old']);
  });

  it('upgrades a blob thumbnail once the durable story arrives', () => {
    const blob = publishedStoryRow({ id: 'new', userId: 'me', mediaUrl: 'blob:local' });
    const durable = publishedStoryRow({ id: 'new', userId: 'me', mediaUrl: 'https://cdn.example/real.jpg' });
    const next = replaceStoryInStrip([blob], durable);
    expect(next?.[0].media_url).toBe('https://cdn.example/real.jpg');
    expect(replaceStoryInStrip([blob], publishedStoryRow({ id: 'other', userId: 'x', mediaUrl: 'https://x' }))).toEqual([blob]);
  });

  it('keeps the member\'s own stories when a late Home page would wipe them', () => {
    const mine = publishedStoryRow({ id: 'mine', userId: 'me', mediaUrl: 'https://cdn.example/mine.jpg' });
    const page = publishedStoryRow({ id: 'page', userId: 'other', mediaUrl: 'https://cdn.example/page.jpg' });
    expect(keepViewerStoriesInStrip([page], [mine, page], 'me', 12).map((row) => row.id)).toEqual(['mine', 'page']);
    const ranked = keepViewerStoryIdsInRanking(
      { surface: 'stories', personalized: false, items: [{ id: 'page', score: 0, reason: 'popular' }] },
      ['mine'],
      12,
    );
    expect(ranked.items.map((item) => item.id)).toEqual(['mine', 'page']);
  });
});
