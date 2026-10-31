import { describe, expect, it } from 'vitest';
import { rankCandidates, ratingPoints, toCandidateFacts, type CandidateFacts } from './qualification';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

const facts = (n: number, overrides: Partial<CandidateFacts> = {}): CandidateFacts => ({
  id: id(n), ownerId: id(100 + n), name: `Especialista ${n}`, verified: false, country: 'PT', languages: ['Português'], ratingAvg: null, ratingCount: 0, createdAt: '2026-01-01T00:00:00Z', ...overrides,
});

const exact = (...ids: string[]) => new Map(ids.map((value) => [value, { exact: true }]));

describe('rankCandidates — the most qualified first, with the reasons the member reads', () => {
  it('scores the exact kind, the country, the verification, a damped rating and the language, each as a code', () => {
    const ana = facts(1, { verified: true, country: 'PT', languages: ['Português', 'English'], ratingAvg: 4.8, ratingCount: 12 });
    const ranked = rankCandidates({ candidates: [ana], kindMatches: exact(ana.id), country: 'PT', language: 'pt' });
    expect(ranked[0].reasons).toEqual(['exact_kind', 'country', 'verified', 'rating', 'language']);
    expect(ranked[0].exact).toBe(true);
    // 100 + 30 + 20 + 25 · (4.8 / 5) · 12 / 15 + 10
    expect(ranked[0].score).toBeCloseTo(100 + 30 + 20 + 19.2 + 10, 5);
  });

  it('gives part of the kind points, and no reason, to a specialist of the right area who is not the exact kind — and nothing to one with no kind fit', () => {
    const partial = facts(1);
    const none = facts(2);
    const ranked = rankCandidates({ candidates: [none, partial], kindMatches: new Map([[partial.id, { exact: false }]]), country: null, language: 'en' });
    expect(ranked.map((r) => r.candidate.id)).toEqual([partial.id, none.id]);
    expect(ranked[0]).toMatchObject({ score: 40, reasons: [], exact: false });
    expect(ranked[1]).toMatchObject({ score: 0, reasons: [] });
  });

  it('counts a rating only from three reviews on, damped by how many there are: one five-star review never beats a verified page', () => {
    expect(ratingPoints(5, 1)).toBe(0);
    expect(ratingPoints(5, 2)).toBe(0);
    expect(ratingPoints(5, 3)).toBeCloseTo(12.5, 5);
    expect(ratingPoints(4, 100)).toBeCloseTo(25 * 0.8 * (100 / 103), 5);
    expect(ratingPoints(null, 50)).toBe(0);
    const oneStar = facts(1, { ratingAvg: 5, ratingCount: 1 });
    const verified = facts(2, { verified: true });
    const ranked = rankCandidates({ candidates: [oneStar, verified], kindMatches: new Map(), country: null, language: 'pt' });
    expect(ranked.map((r) => r.candidate.id)).toEqual([verified.id, oneStar.id]);
    expect(ranked[1].reasons).not.toContain('rating');
  });

  it('reads the language the way the profile writes it, in any of the app languages', () => {
    const spoken = (languages: string[], language: string) =>
      rankCandidates({ candidates: [facts(1, { languages })], kindMatches: new Map(), country: null, language })[0].reasons;
    expect(spoken(['Português'], 'pt')).toEqual(['language']);
    expect(spoken(['portugues', 'Inglês'], 'en')).toEqual(['language']);
    expect(spoken(['Français'], 'fr')).toEqual(['language']);
    expect(spoken(['Castelhano'], 'es')).toEqual(['language']);
    expect(spoken(['Deutsch'], 'pt')).toEqual([]);
  });

  it('breaks ties by more reviews, then verification, then the older page — never by name', () => {
    const zed = facts(1, { name: 'Zed', ratingAvg: 4, ratingCount: 10, createdAt: '2026-03-01T00:00:00Z' });
    const ana = facts(2, { name: 'Ana', ratingAvg: 4, ratingCount: 10, createdAt: '2026-04-01T00:00:00Z' });
    const bea = facts(3, { name: 'Bea', ratingAvg: 4, ratingCount: 10, createdAt: '2026-04-01T00:00:00Z', verified: true });
    // The same score for Zed and Ana (same rating, same reviews): the older page first, whatever the names say.
    const tied = rankCandidates({ candidates: [ana, zed], kindMatches: new Map(), country: null, language: 'pt' });
    expect(tied.map((r) => r.candidate.name)).toEqual(['Zed', 'Ana']);
    // Verified scores more; among the unverified with equal scores, more reviews first.
    const more = facts(4, { name: 'Yara', ratingAvg: 3.2, ratingCount: 40, createdAt: '2026-05-01T00:00:00Z' });
    const scored = rankCandidates({ candidates: [ana, bea, more], kindMatches: new Map(), country: null, language: 'pt' });
    expect(scored[0].candidate.name).toBe('Bea');
    // A page without a date comes after a dated one when everything else is equal.
    const undated = facts(5, { name: 'Aaron', ratingAvg: 4, ratingCount: 10, createdAt: null });
    expect(rankCandidates({ candidates: [undated, ana], kindMatches: new Map(), country: null, language: 'pt' }).map((r) => r.candidate.name)).toEqual(['Ana', 'Aaron']);
  });

  it('prefers the exact kind in the case\'s country over a verified page elsewhere', () => {
    const exactAbroad = facts(1, { country: 'FR', verified: true });
    const partialHome = facts(2, { country: 'PT' });
    const ranked = rankCandidates({ candidates: [partialHome, exactAbroad], kindMatches: exact(exactAbroad.id), country: 'PT', language: 'pt' });
    expect(ranked.map((r) => r.candidate.id)).toEqual([exactAbroad.id, partialHome.id]);
    expect(ranked[0].reasons).toEqual(['exact_kind', 'verified', 'language']);
    expect(ranked[1].reasons).toEqual(['country', 'language']);
  });
});

describe('toCandidateFacts — the gate\'s rows, read strictly', () => {
  it('reads a row with every fact, bounds the lists, and drops what is not a candidate', () => {
    expect(toCandidateFacts({ id: id(1).toUpperCase(), owner_id: id(2), name: ' Ana Advogada ', avatar_url: 'x', verified: true, country: 'PT', languages: ['Português', 7, 'English'], rating_avg: 4.8, rating_count: 12, created_at: '2026-01-02T00:00:00Z' }))
      .toEqual({ id: id(1), ownerId: id(2), name: 'Ana Advogada', verified: true, country: 'PT', languages: ['Português', 'English'], ratingAvg: 4.8, ratingCount: 12, createdAt: '2026-01-02T00:00:00Z' });
    // No reviews: no average, whatever the row says; an unreadable country or owner is null.
    expect(toCandidateFacts({ id: id(3), owner_id: 'owner', name: 'Rita', verified: 'yes', country: 'Portugal', languages: null, rating_avg: 5, rating_count: 0 }))
      .toEqual({ id: id(3), ownerId: null, name: 'Rita', verified: false, country: null, languages: [], ratingAvg: null, ratingCount: 0, createdAt: null });
    // A long name is cut between words: half an address at the cut never reads as one.
    expect(toCandidateFacts({ id: id(5), name: `${'Consultoria '.repeat(9)}geral@vistos.pt` })?.name).toBe('Consultoria '.repeat(9).trim());
    expect(toCandidateFacts({ id: 'nope', name: 'x' })).toBeNull();
    expect(toCandidateFacts({ id: id(4), name: '' })).toBeNull();
  });
});
