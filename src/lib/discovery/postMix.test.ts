import { describe, expect, it } from 'vitest';
import { createPostMixer } from './postMix';
import { neutralDiscoveryBudget } from './budget';
import type { DiscoveryBudget } from './types';

interface Item { id: string; type: string }

const post = (id: string): Item => ({ id, type: 'post' });
const ids = (items: readonly Item[]) => items.map((item) => item.id).join(',');

/** Followed items are named f*, suggested ones s*. */
const options = (budget: DiscoveryBudget, enabled = true) => ({
  budget,
  enabled,
  isMixable: (item: Item) => item.type === 'post',
  isDiscovery: (item: Item) => item.id.startsWith('s'),
});

describe('post mix', () => {
  const budget = neutralDiscoveryBudget(); // 15%

  it('promotes followed posts while the suggested quota is spent', () => {
    const items = [post('s1'), post('s2'), post('f1'), post('s3'), post('f2'), post('f3')];
    const arranged = createPostMixer<Item>().arrange(items, options(budget));
    // Followed first: a suggested post only takes a slot once the quota allows one, which on
    // a six-item window with three followed posts is after them.
    expect(ids(arranged)).toBe('f1,f2,f3,s1,s2,s3');
  });

  it('gives way rather than leaving a gap when there is nothing followed to promote', () => {
    const items = [post('s1'), post('s2'), post('s3'), post('s4')];
    const arranged = createPostMixer<Item>().arrange(items, options(budget));
    expect(ids(arranged)).toBe('s1,s2,s3,s4');
  });

  it('is a no-op for a feed that is entirely from followed accounts', () => {
    const items = [post('f1'), post('f2'), post('f3')];
    const mixer = createPostMixer<Item>();
    expect(mixer.arrange(items, options(budget))).toEqual(items);
  });

  it('leaves everything that is not a post exactly where it is', () => {
    const items: Item[] = [
      post('s1'),
      { id: 'story-a', type: 'turismo_group' },
      post('f1'),
      { id: 'event-a', type: 'event_group' },
      post('s2'),
    ];
    const arranged = createPostMixer<Item>().arrange(items, options(budget));
    expect(arranged[1]).toBe(items[1]);
    expect(arranged[3]).toBe(items[3]);
    expect(ids(arranged)).toBe('f1,story-a,s1,event-a,s2');
  });

  it('keeps a slot on the item it was first given, whatever the budget does next', () => {
    const mixer = createPostMixer<Item>();
    const page = [post('s1'), post('s2'), post('f1')];
    const first = mixer.arrange(page, options(budget));
    const generous: DiscoveryBudget = { ...budget, targetShare: 0.9 };
    const second = mixer.arrange(page, options(generous));
    expect(ids(second)).toBe(ids(first));
  });

  it('never moves what is already drawn when a page arrives underneath', () => {
    const mixer = createPostMixer<Item>();
    const firstPage = [post('s1'), post('s2'), post('f1'), post('s3')];
    const drawn = mixer.arrange(firstPage, options(budget));
    const withSecondPage = mixer.arrange([...firstPage, post('f2'), post('s4'), post('f3')], options(budget));
    expect(ids(withSecondPage).startsWith(ids(drawn))).toBe(true);
  });

  it('shows every item exactly once', () => {
    const items = Array.from({ length: 30 }, (_, index) => post((index % 3 === 0 ? 'f' : 's') + index));
    const arranged = createPostMixer<Item>().arrange(items, options(budget));
    expect(new Set(arranged.map((item) => item.id)).size).toBe(items.length);
    expect(arranged).toHaveLength(items.length);
  });

  it('re-decides a slot whose item is gone instead of leaving it empty', () => {
    const mixer = createPostMixer<Item>();
    const page = [post('s1'), post('f1'), post('f2')];
    mixer.arrange(page, options(budget));
    const withoutF1 = mixer.arrange([post('s1'), post('f2')], options(budget));
    expect(ids(withoutF1)).toBe('f2,s1');
  });

  it('leaves the order alone while it is disabled, but records what was drawn', () => {
    const items = [post('s1'), post('s2'), post('f1')];
    const mixer = createPostMixer<Item>();
    expect(mixer.arrange(items, options(budget, false))).toEqual(items);
    // The slots drawn before the follow sets arrived keep their items: switching on must not
    // re-order posts the reader is already looking at.
    expect(mixer.committed()).toEqual(['post:s1', 'post:s2', 'post:f1']);
  });

  it('applies the mix only below what was drawn when it is switched on mid-scroll', () => {
    const mixer = createPostMixer<Item>();
    const firstPaint = [post('s1'), post('s2'), post('f1')];
    mixer.arrange(firstPaint, options(budget, false));
    const withFollowSets = mixer.arrange([...firstPaint, post('f2'), post('s3'), post('f3')], options(budget));
    // The first three slots are exactly what the reader already saw...
    expect(ids(withFollowSets).startsWith('s1,s2,f1')).toBe(true);
    // ...and the quota governs the rest.
    expect(ids(withFollowSets)).toBe('s1,s2,f1,f2,f3,s3');
  });
});
