/**
 * Shorts / glass suggestion Acompanhar: top seam must follow the card curve
 * (opaque face + tuck), same geometry as feed-post-face + comment field —
 * never square blue corners showing through a transparent face.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '../index.css'), 'utf8');
const people = readFileSync(join(here, './PeopleSuggestions.tsx'), 'utf8');

describe('suggestion Acompanhar tuck curve', () => {
  it('keeps the feed/glass comment-tuck band geometry', () => {
    expect(css).toContain('suggestion-card-action--comment');
    expect(css).toMatch(
      /\.suggestion-card--on-glass[\s\S]*border-radius:\s*0 0 var\(--ui-radius/,
    );
    expect(css).toContain('margin-top: calc(-1 * var(--ui-radius');
  });

  it('paints an opaque glass face so the blue top follows the card curve', () => {
    expect(css).toContain('.suggestion-card--on-glass .suggestion-card-face');
    expect(css).toMatch(
      /\.suggestion-card--on-glass \.suggestion-card-face \{[^}]*background:\s*rgba\(32,\s*32,\s*34,\s*0\.97\)/,
    );
    expect(css).toMatch(
      /\.shorts-suggestion-page \.suggestion-card \.suggestion-card-face \{[^}]*background:\s*rgba\(32,\s*32,\s*34,\s*0\.97\)/,
    );
  });

  it('lets Avatar decide the ring from live stories (never forced on every tile)', () => {
    expect(people).not.toContain('storyRing="unseen"');
    expect(people).toContain('userId={person.id}');
  });
});
