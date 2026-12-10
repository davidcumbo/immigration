import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** A new search must not flash the previous query's hits or chain genre walks. */
describe('Search opens without stale results', () => {
  const page = readSource('src/pages/SearchPage.tsx');

  it('clears results when starting a fresh query (no cursor)', () => {
    expect(page).toMatch(/else \{\s*setLoading\(true\);\s*[\s\S]*?setResults\(\[\]\);/);
  });

  it('keeps the genre sentinel durable across reveal count bumps', () => {
    expect(page).toContain('revealNextGenreRef');
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[genreRevealDone, urlQuery\]/,
    );
    expect(page).not.toMatch(/\}, \[revealNextGenre, revealedGenreCount, genreQueue\.length\]/);
  });
});
