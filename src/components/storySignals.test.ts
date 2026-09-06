import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Story recommendation signals — asserted against source, same approach as
 * feedPageClient.test.ts and homeSidebarClient.test.ts: neither StoryLightbox nor
 * StoriesCoverflow has a rendering harness in this suite, so the properties that matter
 * (which events fire, and that they fire from exactly one place) are checked in the code.
 */

const LIGHTBOX_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/components/StoryLightbox.tsx'),
  'utf8'
);
const COVERFLOW_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/components/StoriesCoverflow.tsx'),
  'utf8'
);

describe('story_open is emitted from exactly one place', () => {
  it('StoryLightbox emits it, from its own dwell-tracking effect', () => {
    expect(LIGHTBOX_SOURCE).toMatch(
      /recordRecEvent\(\{ type: 'story_open', kind: 'story', id \}, 'stories'\)/
    );
  });

  it('StoriesCoverflow no longer emits it — the lightbox handles both the initial open ' +
    'and in-viewer navigation, which the strip never sees', () => {
    expect(COVERFLOW_SOURCE).not.toMatch(/type:\s*'story_open'/);
  });
});

describe('dwell classifies into story_complete vs story_skip, never a third label', () => {
  it('both outcomes are reported from the same effect cleanup, keyed on elapsed time', () => {
    const idx = LIGHTBOX_SOURCE.indexOf('QUICK_SKIP_MS');
    expect(idx).toBeGreaterThan(-1);
    const block = LIGHTBOX_SOURCE.slice(idx, idx + 800);
    expect(block).toContain("'story_skip'");
    expect(block).toContain("'story_complete'");
    // One recordRecEvent call decides between them via a ternary, not two separate calls —
    // the property that keeps this from being an extra write per story.
    expect(block).toMatch(/dwellMs < QUICK_SKIP_MS \? 'story_skip' : 'story_complete'/);
  });

  it('the effect body itself makes exactly one recordRecEvent call on open and one on close', () => {
    const idx = LIGHTBOX_SOURCE.indexOf('useEffect(() => {\n    if (!story) return;\n    const id = story.id;');
    expect(idx).toBeGreaterThan(-1);
    const block = LIGHTBOX_SOURCE.slice(idx, idx + 500);
    const calls = block.match(/recordRecEvent\(/g) ?? [];
    expect(calls.length).toBe(2);
  });
});

describe('reaction is now a recommendation signal, not just a counter bump', () => {
  it('react() reports story_reaction only after the RPC actually succeeds', () => {
    const idx = LIGHTBOX_SOURCE.indexOf('const react = async');
    expect(idx).toBeGreaterThan(-1);
    const end = LIGHTBOX_SOURCE.indexOf('\n  };', idx);
    const block = LIGHTBOX_SOURCE.slice(idx, end);
    // react() takes an explicit `target` (several slides are mounted at once in the
    // scroll-snap list, so there is no single closed-over "the current story" to react
    // to) — the recorded event names whichever slide was actually reacted to.
    expect(block).toMatch(/recordRecEvent\(\{ type: 'story_reaction', kind: 'story', id: target\.id \}, 'stories'\)/);
    // Inside the success branch (after the error check), not before the RPC call.
    expect(block.indexOf("recordRecEvent")).toBeGreaterThan(block.indexOf('increment_turismo_reactions'));
  });
});

describe('mute/block for a story author reuses the platform action menu, not a bespoke flow', () => {
  it('imports and renders UserActionMenu rather than a story-specific block UI', () => {
    expect(LIGHTBOX_SOURCE).toContain("import { UserActionMenu } from './UserActionMenu';");
    expect(LIGHTBOX_SOURCE).toMatch(/<UserActionMenu\b/);
  });

  it('the menu targets whichever slide was clicked, not just the centred/active one', () => {
    // Several slides mount at once; the trigger button lives inside the per-slide
    // `stories.map((s) => ...)` and must capture that slide's own identity (`s`) rather
    // than reading the single "active" story derived from activeId, or a tap on an
    // off-screen neighbour's button would open the menu against the wrong person.
    expect(LIGHTBOX_SOURCE).toContain('setUserActionsTarget(s)');
    const idx = LIGHTBOX_SOURCE.indexOf('<UserActionMenu');
    const block = LIGHTBOX_SOURCE.slice(idx, idx + 300);
    expect(block).toContain('userId={userActionsTarget.user_id}');
  });

  it('never renders when nothing was clicked', () => {
    expect(LIGHTBOX_SOURCE).toMatch(/\{userActionsTarget && \(/);
  });

  it('the trigger is withheld for the story owner on their own slide', () => {
    expect(LIGHTBOX_SOURCE).toMatch(/slideIsOwner \? \(/);
  });
});
