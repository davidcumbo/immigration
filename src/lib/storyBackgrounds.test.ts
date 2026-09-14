import { describe, it, expect } from 'vitest';
import {
  DEFAULT_STORY_BACKGROUND,
  STORY_BACKGROUNDS,
  STORY_TEXT_MAX_LENGTH,
  storyBackgroundById,
  storyBackgroundCss,
  storyTextScale,
  isLegacyStoryGradientId,
  wrapLines,
} from './storyBackgrounds';

describe('storyBackgroundById', () => {
  it('resolves every shipped preset by its own id', () => {
    for (const background of STORY_BACKGROUNDS) {
      expect(storyBackgroundById(background.id)).toBe(background);
    }
  });

  // The security property this whole design rests on: the database stores an ID, never a
  // colour or a CSS string, so a story can only ever select from this table. An id that is
  // not in it — a retired preset, or a value someone wrote by hand — must degrade to the
  // default rather than render nothing or leak through.
  it('falls back to the default for anything it does not recognise', () => {
    for (const value of [null, undefined, '', 'nope', 'INK', '../../etc', 'red; color: blue']) {
      expect(storyBackgroundById(value)).toBe(DEFAULT_STORY_BACKGROUND);
    }
  });
});

describe('storyBackgroundCss', () => {
  it('renders a gradient built only from the preset table', () => {
    const css = storyBackgroundCss(storyBackgroundById('ocean'));
    expect(css).toContain('linear-gradient(');
    expect(css).toContain('#1D9BF0');
    expect(css).toContain('#0B4F8A');
  });

  it('produces a usable value for every preset', () => {
    for (const background of STORY_BACKGROUNDS) {
      const css = storyBackgroundCss(background);
      expect(css.startsWith('linear-gradient(')).toBe(true);
      expect(css.endsWith(')')).toBe(true);
      // No preset may smuggle a second declaration into the style attribute.
      expect(css).not.toContain(';');
    }
  });
});

describe('preset table', () => {
  it('has unique ids that match the column constraint', () => {
    const ids = STORY_BACKGROUNDS.map((background) => background.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The database enforces `^[a-z0-9_-]{1,40}$`; a preset that could not be stored would
    // be selectable in the composer and then rejected on insert.
    for (const id of ids) expect(id).toMatch(/^[a-z0-9_-]{1,40}$/);
  });

  it('gives every preset at least two stops and a foreground', () => {
    for (const background of STORY_BACKGROUNDS) {
      expect(background.stops.length).toBeGreaterThanOrEqual(2);
      expect(background.foreground).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});

describe('isLegacyStoryGradientId', () => {
  // The single decision StoryText.tsx's whole compatibility branch rests on: every
  // story published before the Canvas photo library existed must keep rendering its
  // original flat-colour gradient exactly as before.
  it('is true for every one of the 10 shipped gradient ids', () => {
    for (const background of STORY_BACKGROUNDS) {
      expect(isLegacyStoryGradientId(background.id)).toBe(true);
    }
  });

  it('is false for a Canvas photo id, so StoryText falls through to the photo catalog', () => {
    expect(isLegacyStoryGradientId('portugal-praca-comercio-lisboa')).toBe(false);
  });

  it('is false for null/undefined/unrecognised values', () => {
    expect(isLegacyStoryGradientId(null)).toBe(false);
    expect(isLegacyStoryGradientId(undefined)).toBe(false);
    expect(isLegacyStoryGradientId('not-a-real-id')).toBe(false);
  });
});

describe('wrapLines', () => {
  // Exported specifically so src/lib/canvas/renderStoryCanvas.ts's photo-background
  // renderer lays text out identically to this legacy gradient renderer.
  it('never returns a line wider than maxWidth for whole words', () => {
    // A tiny fake context: measureText width = character count * 10.
    const context = {
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as CanvasRenderingContext2D;
    const lines = wrapLines(context, 'this is a reasonably long sentence to wrap', 100);
    for (const line of lines) {
      expect(line.length * 10).toBeLessThanOrEqual(100);
    }
  });

  it('preserves the author’s own explicit line breaks', () => {
    const context = { measureText: (text: string) => ({ width: text.length }) } as unknown as CanvasRenderingContext2D;
    const lines = wrapLines(context, 'first\nsecond', 1000);
    expect(lines).toEqual(['first', 'second']);
  });

  it('keeps an empty paragraph as a blank line rather than collapsing it', () => {
    const context = { measureText: (text: string) => ({ width: text.length }) } as unknown as CanvasRenderingContext2D;
    const lines = wrapLines(context, 'first\n\nthird', 1000);
    expect(lines).toEqual(['first', '', 'third']);
  });
});

describe('storyTextScale', () => {
  it('shrinks the type as the message grows', () => {
    const short = storyTextScale('Olá');
    const medium = storyTextScale('x'.repeat(100));
    const long = storyTextScale('x'.repeat(500));
    expect(short).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(long);
  });

  it('stays within a sane range even at the column limit', () => {
    const scale = storyTextScale('x'.repeat(STORY_TEXT_MAX_LENGTH));
    expect(scale).toBeGreaterThan(0.02);
    expect(scale).toBeLessThan(0.2);
  });

  it('ignores surrounding whitespace when sizing', () => {
    expect(storyTextScale('  Olá  ')).toBe(storyTextScale('Olá'));
  });
});
