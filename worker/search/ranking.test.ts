import { describe, expect, it } from 'vitest';
import { rankResults, withoutSpecialistDuplicates, type HydratedResult } from './ranking';
import { planQuery } from './planner';

const plan = planQuery('cozinheiro', { aiSearchAvailable: false });

function result(overrides: Partial<HydratedResult>): HydratedResult {
  return {
    type: 'job',
    id: 'x',
    title: 'x',
    description: null,
    thumbnail: null,
    link: '/x',
    location: null,
    category: null,
    createdAt: null,
    relevance: 5,
    metrics: null,
    meta: null,
    author: null,
    ...overrides,
  };
}

describe('final ranking', () => {
  it('never lets popularity alone overturn a clearly stronger relevance match', () => {
    const [best] = rankResults([
      result({ id: 'weak-but-viral', relevance: 1, metrics: { likes: 1_000_000 } }),
      result({ id: 'strong-match', relevance: 10, metrics: { likes: 0 } }),
    ], plan);
    // The whole point of the bounded multiplier: a viral unrelated result must not beat a
    // highly relevant one just because it has more engagement.
    expect(best.id).toBe('strong-match');
  });

  it('is a no-op ranking difference with a null personalization context', () => {
    const rows = [result({ id: 'a', relevance: 5, location: 'Lisboa, Portugal' })];
    const withNull = rankResults(rows, plan, null);
    const withoutArg = rankResults(rows, plan);
    expect(withNull[0].score).toBe(withoutArg[0].score);
  });

  it('breaks a near-tie in favour of the viewer\'s own city', () => {
    const near = rankResults([
      result({ id: 'lisboa', relevance: 5, location: 'Lisboa, Portugal' }),
      result({ id: 'porto', relevance: 5, location: 'Porto, Portugal' }),
    ], plan, { country: 'Portugal', city: 'Lisboa' });
    expect(near[0].id).toBe('lisboa');
  });

  it('boosts the place named in the query ("em Lisboa") over an equal match elsewhere', () => {
    const withHint = planQuery('alojamento em Lisboa', { aiSearchAvailable: false });
    expect(withHint.locationHint?.toLowerCase()).toContain('lisboa');
    const ranked = rankResults([
      result({ id: 'porto', type: 'accommodation', relevance: 5, location: 'Porto, Portugal', title: 'Quarto' }),
      result({ id: 'lisboa', type: 'accommodation', relevance: 5, location: 'Lisboa, Portugal', title: 'Quarto' }),
    ], withHint, null);
    expect(ranked[0].id).toBe('lisboa');
  });

  it('bounds the personalization boost so it can only ever be a tie-breaker', () => {
    const [withCity, withoutCity] = [
      rankResults([result({ id: 'a', relevance: 5, location: 'Lisboa, Portugal' })], plan, { country: 'Portugal', city: 'Lisboa' })[0],
      rankResults([result({ id: 'a', relevance: 5, location: 'Lisboa, Portugal' })], plan, null)[0],
    ];
    // The documented ceiling: engagement * freshness * personalization together never
    // exceed 1.35x relevance.
    expect(withCity.score).toBeLessThanOrEqual(withoutCity.score * 1.35 + 1e-6);
    expect(withCity.score).toBeGreaterThan(withoutCity.score);
  });

  it('does not personalize a result with no location at all', () => {
    const rows = [result({ id: 'a', relevance: 5, location: null })];
    const boosted = rankResults(rows, plan, { country: 'Portugal', city: 'Lisboa' })[0];
    const base = rankResults(rows, plan, null)[0];
    expect(boosted.score).toBe(base.score);
  });

  it('produces a deterministic order for two exact ties (no personalization)', () => {
    const rows = [
      result({ id: 'b', type: 'post', relevance: 5 }),
      result({ id: 'a', type: 'post', relevance: 5 }),
    ];
    const ranked = rankResults(rows, plan, null);
    // Same score, same type: falls back to id ordering, not insertion order — so page 2
    // can never duplicate or skip a tied row from page 1.
    expect(ranked.map((r) => r.id)).toEqual(['a', 'b']);
  });
});

describe('one person, one result', () => {
  // A specialist is projected twice until the page projection is retired: as the profile and
  // as the page, whose author is the page's owner. The page row is the one kept.
  const OWNER = '00000000-0000-4000-8000-000000000001';
  const page = result({ id: 'page-1', type: 'business', title: 'Sandra Vistos', author: { id: OWNER, name: 'Sandra', avatar: null } });
  const person = result({ id: OWNER, type: 'profile', title: 'Sandra' });
  const other = result({ id: '00000000-0000-4000-8000-000000000002', type: 'profile', title: 'Rui' });

  it("folds a specialist's profile row into their page row, keeping the page and the order", () => {
    const kept = withoutSpecialistDuplicates([person, result({ id: 'j-1' }), page, other]);
    expect(kept.map((r) => r.id)).toEqual(['j-1', 'page-1', other.id]);
  });

  it('keeps a profile whose page is not in the list, and a page row without an author', () => {
    const orphanPage = result({ id: 'page-2', type: 'business', author: null });
    const rows = [person, other, orphanPage];
    expect(withoutSpecialistDuplicates(rows)).toEqual(rows);
  });

  it('is the identity on a list with no page rows at all', () => {
    const rows = [person, other, result({ id: 'j-1' })];
    expect(withoutSpecialistDuplicates(rows)).toEqual(rows);
  });
});
