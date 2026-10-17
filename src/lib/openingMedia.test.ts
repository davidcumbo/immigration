import { beforeEach, expect, it, vi } from 'vitest';
import { openingItems, openingStoryIndexes, preloadOpeningImages } from './openingMedia';
const preload = vi.hoisted(() => vi.fn());
vi.mock('react-dom', () => ({ preload }));
beforeEach(() => preload.mockClear());

it('prioritizes the opening cards in order, including cards between the first two posts', () => {
  const items = [{ type: 'turismo_group', id: 's' }, { type: 'post', id: 'a' },
    { type: 'ad', id: 'ad' }, { type: 'post', id: 'b' }, { type: 'post', id: 'c' }];
  expect(openingItems(items).map(item => item.id)).toEqual(['s', 'a', 'ad', 'b']);
});
it('never mounts an unbounded opening prefix when the feed has few or no posts', () => {
  expect(openingItems(Array.from({ length: 100 }, () => ({ type: 'ad' })))).toHaveLength(5);
  expect(openingItems([])).toEqual([]);
});
it('selects exactly the three central photos, including wraparound and short strips', () => {
  expect(openingStoryIndexes(0, 100)).toEqual([0, 99, 1]);
  expect(openingStoryIndexes(50, 100)).toEqual([50, 49, 51]);
  expect(openingStoryIndexes(99, 100)).toEqual([99, 98, 0]);
  expect(openingStoryIndexes(0, 2)).toEqual([0, 1]);
  expect(openingStoryIndexes(0, 1)).toEqual([0]);
  expect(openingStoryIndexes(0, 0)).toEqual([]);
});
it('bounds preload work and uses the same priority and referrer policy as rendered photos', () => {
  preloadOpeningImages(Array.from({ length: 100 }, (_, index) => `/media/${index}.webp`));
  expect(preload).toHaveBeenCalledTimes(5);
  expect(preload).toHaveBeenNthCalledWith(1, '/media/0.webp', {
    as: 'image', fetchPriority: 'high', referrerPolicy: 'no-referrer',
  });
});
it('rejects unsafe URLs using the shared validator and deduplicates each batch', () => {
  preloadOpeningImages(['javascript:alert(1)', '//untrusted.example/photo', null, '/media/one.webp', '/media/one.webp']);
  expect(preload).toHaveBeenCalledTimes(1);
  expect(preload.mock.calls[0][0]).toBe('/media/one.webp');
});
