import { describe, expect, it } from 'vitest';
import {
  lightboxStoriesAllowed,
  mayShow,
  storiesStripDraw,
  type StoriesStripInput,
  type StoryAllowance,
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

function draw(input: Partial<StoriesStripInput<StripStory>>) {
  const result = storiesStripDraw({
    stories: [S1, S9, SX, SY],
    answer: undefined,
    sessionBlocks: NONE,
    knownBlocked: NONE,
    ranking: [],
    rankingFresh: true,
    cleared: NONE,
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

  it('with no answer: the authors the last answer cleared, ranked ones first', () => {
    expect(draw({ cleared: new Set(['u1', 'u9']), ranking: ['s9'] })).toEqual({ shown: ['s9', 's1'], allowed: ['s1', 's9'] });
  });

  it('with no answer, a session block wins over a vouch and over a clearance', () => {
    expect(draw({ ranking: ['sX'], cleared: new Set(['uX']), sessionBlocks: new Set(['uX']) })).toEqual({ shown: [], allowed: [] });
  });

  it('a block another author set\'s answer named wins over the standing answer for this set', () => {
    expect(draw({ answer: new Set(), knownBlocked: new Set(['uX']) })).toEqual({ shown: ['s1', 's9', 'sY'], allowed: ['s1', 's9', 'sY'] });
    expect(draw({ answer: new Set(), knownBlocked: new Set(['uX']), ranking: ['sX', 's1'] }).shown).toEqual(['s1']);
  });

  it('with no answer, a block another author set\'s answer named wins over a vouch and over a clearance', () => {
    expect(draw({ ranking: ['sX', 's9'], cleared: new Set(['uX', 'u1']), knownBlocked: new Set(['uX']) }))
      .toEqual({ shown: ['s9', 's1'], allowed: ['s1', 's9'] });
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
      ranking: ['s1'], rankingFresh: true, cleared: NONE,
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
    expect(draw({ cleared: new Set(['u9']), ranking: ['sY'] }).allowed).toEqual(['s9', 'sY']);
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
    expect(lightbox).toMatch(/const activeWithdrawn = activeId !== null && frozen\.some\(\(s\) => s\.id === activeId\) && !stories\.some\(\(s\) => s\.id === activeId\);\s*useEffect\(\(\) => \{\s*if \(activeWithdrawn\) onClose\(\);/);
    // The strip hands it what its own block rule allows, always — a first check on its way included.
    expect(readSource('src/components/StoriesCoverflow.tsx')).toContain('allowance={draw.allowance}');
  });
});
