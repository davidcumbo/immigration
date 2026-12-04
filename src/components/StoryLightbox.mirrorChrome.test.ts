/**
 * Story viewer chrome (user row, captions, actions) must sit over the reflective
 * wash — never on a black strip below the mirrored card.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./StoryLightbox.tsx', import.meta.url), 'utf8');

describe('StoryLightbox chrome over mirror', () => {
  it('floats the action row over the wash instead of a black bar below the card', () => {
    expect(source).toContain('Action row floats over the mirrored wash');
    expect(source).toContain('pointer-events-none absolute inset-x-0 bottom-0 z-[46]');
    expect(source).not.toContain('The black bar below the card');
    expect(source).not.toContain('shrink-0 border-t border-black/90 bg-black/25 px-3 backdrop-blur-xl');
  });

  it('keeps header, caption and comment peek above the floating action bar', () => {
    expect(source).toContain('bottom-[4.75rem]');
    expect(source).toContain('from-black/55 via-transparent to-black/55');
  });
});
