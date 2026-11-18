import { describe, expect, it } from 'vitest';
import {
  lightboxStoriesAllowed,
  mayShow,
  storiesStripDraw,
  type StoriesStripInput,
  type StoryAllowance,
  type StoryClearance,
  type StripStory,
} from './storiesStrip';
import { readSource } from '../test/readSource';

const S1 = { id: 's1', user_id: 'u1' };
const S9 = { id: 's9', user_id: 'u9' };
const SX = { id: 'sX', user_id: 'uX' };
const SY = { id: 'sY', user_id: 'uY' };
/** A story the strip no longer holds (a fresh page left it out), still in a list the story viewer froze. */
const GONE = { id: 'sG', user_id: 'uG' };
const NONE: ReadonlySet<string> = new Set();

const allowedOf = (allowance: StoryAllowance) =>
  [S1, S9, SX, SY, GONE].filter((story) => mayShow(allowance, story)).map((story) => story.id);

/** A clearance recorded when no ranking applied to the answer: by author. */
const byAuthor = (authors: string[]): StoryClearance => ({ authors: new Set(authors), stories: NONE });
/** A clearance recorded when a ranking applied to the answer: by story. */
const byStory = (stories: string[]): StoryClearance => ({ authors: NONE, stories: new Set(stories) });
const clearanceOf = (clearance: StoryClearance | undefined) =>
  clearance && { authors: [...clearance.authors].sort(), stories: [...clearance.stories].sort() };

function draw(input: Partial<StoriesStripInput<StripStory>>) {
  const result = storiesStripDraw({
    stories: [S1, S9, SX, SY],
    answer: undefined,
    sessionBlocks: NONE,
    knownBlocked: NONE,
    ranking: [],
    rankingFresh: true,
    cleared: undefined,
    ...input,
  });
  return { shown: result.shown.map((story) => story.id), allowed: allowedOf(result.allowance) };
}

describe('the Home stories strip: what it may draw', () => {
  it('with an answer: everything not blocked, in the ranker\'s order', () => {
    expect(draw({ answer: new Set(['uX']), ranking: ['s9', 's1', 'sY'] })).toEqual({ shown: ['s9', 's1', 'sY'], allowed: ['s1', 's9', 'sY'] });
  });

  it('with an answer and no ranking: newest first, as it always was', () => {
    expect(draw({ answer: new Set(['uX']) })).toEqual({ shown: ['s1', 's9', 'sY'], allowed: ['s1', 's9', 'sY'] });
  });

  it('with an answer, a stale ranking still orders — the answer is what makes it safe', () => {
    expect(draw({ answer: new Set(), ranking: ['sY', 's1'], rankingFresh: false }).shown).toEqual(['sY', 's1']);
  });

  it('a block made in this session is honoured over an answer given before it', () => {
    expect(draw({ answer: new Set(), sessionBlocks: new Set(['uX']) })).toEqual({ shown: ['s1', 's9', 'sY'], allowed: ['s1', 's9', 'sY'] });
  });

  it('with no answer: only what a FRESH ranking vouched for', () => {
    expect(draw({ ranking: ['s9', 'sX'] })).toEqual({ shown: ['s9', 'sX'], allowed: ['s9', 'sX'] });
    expect(draw({ ranking: ['s9', 'sX'], rankingFresh: false })).toEqual({ shown: [], allowed: [] });
  });

  it('the member\'s own stories stay on the strip after viewing, even when a ranking left them out', () => {
    // No standing answer and a stale ranking: only the member's own card stays (fail closed for others).
    expect(draw({ ranking: ['s9'], rankingFresh: false, viewerId: 'u1' })).toEqual({
      shown: ['s1'],
      allowed: ['s1'],
    });
    // With an answer, a ranking that left them out still keeps theirs first, next to the ads.
    expect(draw({ answer: new Set(), ranking: ['s9'], viewerId: 'u1' }).shown).toEqual(['s1', 's9']);
  });

  it('with no answer: the authors the last answer cleared — but only what a ranking that arrived since still ranks (fail closed)', () => {
    // Without a ranking, the clearance by author stands while the re-check is on its way.
    expect(draw({ cleared: byAuthor(['u1', 'u9']) })).toEqual({ shown: ['s1', 's9'], allowed: ['s1', 's9'] });
    // A ranking that has arrived since leaves s1 out. On this surface the ranker's exclusions are
    // blocks and mutes, and the clearance came from an answer no ranking applied to, so it says
    // nothing about that exclusion: s1 is neither drawn nor allowed by its author's clearance.
    // (It used to be drawn after the ranked ones: an author clearance outweighed a newer exclusion.)
    expect(draw({ cleared: byAuthor(['u1', 'u9']), ranking: ['s9'] })).toEqual({ shown: ['s9'], allowed: ['s9'] });
    // A stale ranking excludes the same way; it just vouches for nothing on its own.
    expect(draw({ cleared: byAuthor(['u1', 'u9']), ranking: ['s9'], rankingFresh: false })).toEqual({ shown: ['s9'], allowed: ['s9'] });
  });

  it('with no answer, a session block wins over a vouch and over a clearance', () => {
    expect(draw({ ranking: ['sX'], cleared: byAuthor(['uX']), sessionBlocks: new Set(['uX']) })).toEqual({ shown: [], allowed: [] });
  });

  it('a block another author set\'s answer named wins over the standing answer for this set', () => {
    expect(draw({ answer: new Set(), knownBlocked: new Set(['uX']) })).toEqual({ shown: ['s1', 's9', 'sY'], allowed: ['s1', 's9', 'sY'] });
    expect(draw({ answer: new Set(), knownBlocked: new Set(['uX']), ranking: ['sX', 's1'] }).shown).toEqual(['s1']);
  });

  it('with no answer, a block another author set\'s answer named wins over a vouch and over a clearance', () => {
    expect(draw({ ranking: ['sX', 's9', 's1'], cleared: byAuthor(['uX', 'u1']), knownBlocked: new Set(['uX']) }))
      .toEqual({ shown: ['s9', 's1'], allowed: ['s1', 's9'] });
    expect(draw({ cleared: byAuthor(['uX', 'u1']), knownBlocked: new Set(['uX']) })).toEqual({ shown: ['s1'], allowed: ['s1'] });
  });
});

describe('what the strip lets the story viewer show: covered by the current answer, or vouched for — nothing else', () => {
  it('a story the strip no longer holds is of unknown status: refused, unless a fresh ranking names it', () => {
    // The fresh page left sX out (the Worker filtered it: uX blocked the viewer) and covers only u1.
    expect(draw({ stories: [S1], answer: new Set(), ranking: ['s1'] }).allowed).toEqual(['s1']);
    expect(draw({ stories: [S1], answer: new Set(), ranking: ['s1', 'sG'] }).allowed).toEqual(['s1', 'sG']);
    expect(draw({ stories: [S1], answer: new Set(), ranking: ['s1', 'sG'], rankingFresh: false }).allowed).toEqual(['s1']);
  });

  it('with a standing answer, a ranking that applies decides by story: one it left out is refused, though its author is held and cleared', () => {
    // The answer (about u1 and uX) predates uX blocking the viewer; the fresh ranking left sX out.
    const result = storiesStripDraw({
      stories: [S1, SX], answer: new Set(), sessionBlocks: NONE, knownBlocked: NONE,
      ranking: ['s1'], rankingFresh: true, cleared: undefined,
    });
    expect(result.shown.map((story) => story.id)).toEqual(['s1']);
    expect(allowedOf(result.allowance)).toEqual(['s1']);
    expect(lightboxStoriesAllowed([S1, SX], NONE, result.allowance).map((story) => story.id)).toEqual(['s1']);
    // … and a stale ranking that applies still draws (and allows) only what it ranked.
    expect(draw({ stories: [S1, SX], answer: new Set(), ranking: ['s1'], rankingFresh: false })).toEqual({ shown: ['s1'], allowed: ['s1'] });
  });

  it('a vouch never outweighs an answer that names the author blocked', () => {
    expect(draw({ stories: [S1], answer: new Set(['uX']), ranking: ['s1', 'sX'] }).allowed).toEqual(['s1']);
  });

  it('nothing held that has not expired: nothing is covered (that "answer" asked about nobody)', () => {
    expect(draw({ stories: [], answer: NONE }).allowed).toEqual([]);
  });

  it('a failed or missing answer covers nobody: only the clearance while it is re-asked, and the vouched', () => {
    expect(draw({ cleared: byAuthor(['u9']) }).allowed).toEqual(['s9']);
    // … and a fresh ranking that leaves s9 out takes it out of the clearance too (fail closed).
    expect(draw({ cleared: byAuthor(['u9']), ranking: ['sY'] }).allowed).toEqual(['sY']);
  });
});

describe('the story viewer: its frozen list honours a block, and a fresh answer, while it is open', () => {
  const frozen = [S1, SX, { id: 'sX2', user_id: 'uX' }, S9];
  const covering = (authors: string[], stories: string[] = []): StoryAllowance =>
    ({ blocked: NONE, authors: new Set(authors), stories: new Set(stories) });

  it('leaves out every story by an account blocked or muted in this session, and what the caller does not cover', () => {
    expect(lightboxStoriesAllowed(frozen, new Set(['uX']), undefined).map((story) => story.id)).toEqual(['s1', 's9']);
    expect(lightboxStoriesAllowed(frozen, NONE, covering(['u1', 'uX'])).map((story) => story.id)).toEqual(['s1', 'sX', 'sX2']);
    expect(lightboxStoriesAllowed(frozen, NONE, covering(['u1'], ['s9'])).map((story) => story.id)).toEqual(['s1', 's9']);
  });

  it('keeps the very same list when nothing is left out (the slides built from it stay)', () => {
    expect(lightboxStoriesAllowed(frozen, new Set(['uZ']), covering(['u1', 'uX', 'u9']))).toBe(frozen);
  });

  it('is what the viewer draws from, and the viewer leaves a story withdrawn while it is read', () => {
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    expect(lightbox).toContain('() => lightboxStoriesAllowed(frozen, sessionBlocked, allowance),');
    expect(lightbox).toMatch(/const activeWithdrawn = activeId !== null && !adsOnlyPreview\s*&& frozen\.some\(\(s\) => s\.id === activeId\) && !stories\.some\(\(s\) => s\.id === activeId\);\s*useEffect\(\(\) => \{\s*if \(activeWithdrawn\) onClose\(\);/);
    // The strip hands it what its own block rule allows, always — a first check on its way included.
    expect(readSource('src/components/StoriesCoverflow.tsx')).toContain('allowance={draw.allowance}');
  });
});

describe('what the strip keeps while the next author set is checked: what the standing answer let it draw', () => {
  const full = (input: Partial<StoriesStripInput<StripStory>>) => storiesStripDraw({
    stories: [S1, S9, SX, SY], answer: undefined, sessionBlocks: NONE, knownBlocked: NONE,
    ranking: [], rankingFresh: true, cleared: undefined, ...input,
  });

  it('no ranking applied to the answer: by author, every one it did not name', () => {
    expect(clearanceOf(full({ answer: new Set(['uX']) }).clearance)).toEqual({ authors: ['u1', 'u9', 'uY'], stories: [] });
  });

  it('a ranking applied: by story, exactly what was drawn — not what it merely vouched for, not by author', () => {
    expect(clearanceOf(full({ stories: [S1, SX], answer: new Set(), ranking: ['s1', 'sG'] }).clearance))
      .toEqual({ authors: [], stories: ['s1'] });
    expect(clearanceOf(full({ stories: [S1, SX], answer: new Set(), ranking: ['s1'], rankingFresh: false }).clearance))
      .toEqual({ authors: [], stories: ['s1'] });
  });

  it('no answer: nothing to keep', () => {
    expect(full({ ranking: ['s1'] }).clearance).toBeUndefined();
    expect(full({ cleared: byAuthor(['u1']) }).clearance).toBeUndefined();
  });

  it('a clearance by story brings back only those stories — never another by the same cleared author (round 7, blocker 1)', () => {
    // The answer for {u1, uX} cleared both; a fresh ranking left sX out (uX blocked the viewer since);
    // the rows then bring a new author set, whose check is on its way.
    const standing = full({ stories: [S1, SX], answer: new Set(), ranking: ['s1'] });
    expect(standing.shown.map((story) => story.id)).toEqual(['s1']);
    for (const rankingFresh of [true, false]) {
      const checking = full({ stories: [S1, SX, SY], ranking: ['s1'], rankingFresh, cleared: standing.clearance });
      expect(checking.shown.map((story) => story.id)).toEqual(['s1']);
      expect(allowedOf(checking.allowance)).toEqual(['s1']);
      expect(lightboxStoriesAllowed([S1, SX], NONE, checking.allowance).map((story) => story.id)).toEqual(['s1']);
    }
    // A clearance by story, as any clearance, never outweighs a known block.
    expect(draw({ cleared: byStory(['sX', 's1']), knownBlocked: new Set(['uX']) })).toEqual({ shown: ['s1'], allowed: ['s1'] });
  });
});

describe('a ranking that matches none of the held stories (round 7)', () => {
  it('non-empty: it left every held story out — none is drawn, none allowed by author (fresh or not); fresh, it still vouches for what it ranked', () => {
    for (const rankingFresh of [true, false]) {
      const result = storiesStripDraw({
        stories: [S1, SX], answer: new Set(), sessionBlocks: NONE, knownBlocked: NONE,
        ranking: ['sG'], rankingFresh, cleared: undefined,
      });
      expect(result.shown).toEqual([]);
      expect(allowedOf(result.allowance)).toEqual(rankingFresh ? ['sG'] : []);
      expect(clearanceOf(result.clearance)).toEqual({ authors: [], stories: [] });
      expect(lightboxStoriesAllowed([S1, SX], NONE, result.allowance)).toEqual([]);
    }
  });

  it('ranking only a story the answer blocks: nothing drawn', () => {
    expect(draw({ stories: [S1, SX], answer: new Set(['uX']), ranking: ['sX'] })).toEqual({ shown: [], allowed: [] });
  });

  it('no ranking at all: the answer covers every author it did not name — the documented limit', () => {
    expect(draw({ stories: [S1, SX], answer: new Set(), ranking: [] })).toEqual({ shown: ['s1', 'sX'], allowed: ['s1', 'sX'] });
  });
});
