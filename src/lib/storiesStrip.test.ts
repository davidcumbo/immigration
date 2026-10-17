import { describe, expect, it } from 'vitest';
import { lightboxStoriesAllowed, storiesStripDraw, type StoriesStripInput, type StripStory } from './storiesStrip';
import { readSource } from '../test/readSource';

const S1 = { id: 's1', user_id: 'u1' };
const S9 = { id: 's9', user_id: 'u9' };
const SX = { id: 'sX', user_id: 'uX' };
const SY = { id: 'sY', user_id: 'uY' };
const NONE: ReadonlySet<string> = new Set();

function draw(input: Partial<StoriesStripInput<StripStory>>) {
  const result = storiesStripDraw({
    stories: [S1, S9, SX, SY],
    answer: undefined,
    sessionBlocks: NONE,
    ranking: [],
    rankingFresh: true,
    cleared: NONE,
    ...input,
  });
  return { shown: result.shown.map((story) => story.id), refused: [...result.refused].sort() };
}

describe('the Home stories strip: what it may draw', () => {
  it('with an answer: everything not blocked, in the ranker\'s order', () => {
    expect(draw({ answer: new Set(['uX']), ranking: ['s9', 's1', 'sY'] })).toEqual({ shown: ['s9', 's1', 'sY'], refused: ['sX'] });
  });

  it('with an answer and no ranking: newest first, as it always was', () => {
    expect(draw({ answer: new Set(['uX']) })).toEqual({ shown: ['s1', 's9', 'sY'], refused: ['sX'] });
  });

  it('with an answer, a stale ranking still orders — the answer is what makes it safe', () => {
    expect(draw({ answer: new Set(), ranking: ['sY', 's1'], rankingFresh: false }).shown).toEqual(['sY', 's1']);
  });

  it('a block made in this session is honoured over an answer given before it', () => {
    expect(draw({ answer: new Set(), sessionBlocks: new Set(['uX']) })).toEqual({ shown: ['s1', 's9', 'sY'], refused: ['sX'] });
  });

  it('with no answer: only what a FRESH ranking vouched for', () => {
    expect(draw({ ranking: ['s9', 'sX'] })).toEqual({ shown: ['s9', 'sX'], refused: ['s1', 'sY'] });
    expect(draw({ ranking: ['s9', 'sX'], rankingFresh: false })).toEqual({ shown: [], refused: ['s1', 's9', 'sX', 'sY'] });
  });

  it('with no answer: the authors the last answer cleared, ranked ones first', () => {
    expect(draw({ cleared: new Set(['u1', 'u9']), ranking: ['s9'] })).toEqual({ shown: ['s9', 's1'], refused: ['sX', 'sY'] });
  });

  it('with no answer, a session block wins over a vouch and over a clearance', () => {
    expect(draw({ ranking: ['sX'], cleared: new Set(['uX']), sessionBlocks: new Set(['uX']) })).toEqual({
      shown: [], refused: ['s1', 's9', 'sX', 'sY'],
    });
  });
});

describe('the story viewer: its frozen list honours a block made while it is open', () => {
  const frozen = [S1, SX, { id: 'sX2', user_id: 'uX' }, S9];

  it('leaves out every story by an account blocked or muted in this session, and what the caller refuses', () => {
    expect(lightboxStoriesAllowed(frozen, new Set(['uX']), undefined).map((story) => story.id)).toEqual(['s1', 's9']);
    expect(lightboxStoriesAllowed(frozen, NONE, new Set(['s9'])).map((story) => story.id)).toEqual(['s1', 'sX', 'sX2']);
  });

  it('keeps the very same list when nothing is left out (the slides built from it stay)', () => {
    expect(lightboxStoriesAllowed(frozen, new Set(['uZ']), new Set(['sZ']))).toBe(frozen);
  });

  it('is what the viewer draws from, and the viewer leaves a story withdrawn while it is read', () => {
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    expect(lightbox).toContain('() => lightboxStoriesAllowed(frozen, sessionBlocked, refusedIds),');
    expect(lightbox).toMatch(/const activeWithdrawn = activeId !== null && frozen\.some\(\(s\) => s\.id === activeId\) && !stories\.some\(\(s\) => s\.id === activeId\);\s*useEffect\(\(\) => \{\s*if \(activeWithdrawn\) onClose\(\);/);
    // The strip hands it what its block rule refuses (not while a first check is on its way).
    expect(readSource('src/components/StoriesCoverflow.tsx')).toContain('refusedIds={blockPending ? NO_ACCOUNTS : draw.refused}');
  });
});
