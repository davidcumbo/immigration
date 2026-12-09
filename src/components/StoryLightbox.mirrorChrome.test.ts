/**
 * Story viewer: reflective wash fills the rounded card; header/captions sit over
 * the wash; the reply/react row lives on the black stage below the card.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, './StoryLightbox.tsx'), 'utf8');
const wash = readFileSync(join(here, './media/ReflectiveMediaWash.tsx'), 'utf8');

describe('StoryLightbox chrome over mirror', () => {
  it('keeps the reply/react row on the black stage below the full-bleed rounded card', () => {
    expect(source).toContain('data-testid="story-viewer-card"');
    expect(source).toContain('data-testid="story-viewer-actions"');
    expect(source).toMatch(
      /data-testid="story-viewer-card"[\s\S]*?rounded-\[var\(--ui-radius\)\]/,
    );
    expect(source).toContain('paddingLeft: 0');
    expect(source).toContain('paddingRight: 0');
    expect(source).toContain('pt-[17px]');
    expect(source).toContain('h-11');
    expect(source).toContain("max(2.6875rem, env(safe-area-inset-bottom))");
    expect(source).toContain('Action row on the black stage below the rounded card');
    expect(source).not.toContain('Action row floats over the mirrored wash');
    expect(source).not.toContain('pointer-events-none absolute inset-x-0 bottom-0 z-[46]');
    expect(source).not.toContain('rounded-[1.75rem]');
    expect(source).not.toContain('The black bar below the card');
    expect(source).not.toContain('shrink-0 border-t border-black/90 bg-black/25 px-3 backdrop-blur-xl');
  });

  it('keeps header and caption near the card floor (actions are outside)', () => {
    expect(source).toContain('bottom-4 z-20');
    expect(source).toContain('from-black/40 to-transparent');
    expect(source).toContain('from-black/[0.34] to-transparent');
    expect(source).not.toContain('from-black/55 via-transparent to-black/55');
    expect(source).not.toContain('bottom-[4.75rem]');
  });

  it('does not veil the shared mirror with a full-card scrim', () => {
    expect(source).toContain('Do not paint a');
    expect(source).toContain('shared ReflectiveMediaWash');
    expect(source).toContain('h-[22%]');
    expect(source).toContain('h-[26%]');
  });

  it('pins the reflective wash under the sharp media and chrome', () => {
    expect(wash).toContain('absolute inset-0 z-0 isolate overflow-hidden');
    expect(wash).toContain('data-testid="reflective-media-wash-root"');
    expect(source).toContain('z-20 flex items-start justify-between');
    expect(source).toContain('bottom-4 z-20');
  });

  it('mirrors vertically into top/bottom leftover bands only (letterbox)', () => {
    expect(wash).toContain('data-testid="reflective-media-wash-top"');
    expect(wash).toContain('data-testid="reflective-media-wash-bottom"');
    expect(wash).toContain('scaleY(-1)');
    expect(wash).toContain('origin-top');
    expect(wash).toContain('origin-bottom');
    expect(wash).toContain('letterbox');
    expect(wash).toContain('blur-[28px]');
  });

  it('keeps frosted cover fill for non-letterbox leftover (no vertical mirror)', () => {
    expect(wash).toContain('-inset-[12%]');
    expect(wash).toContain('h-[124%]');
    expect(wash).toContain('w-[124%]');
    expect(wash).toContain('from-black/20 via-black/10 to-black/60');
    expect(wash).not.toContain('scale-[1.35]');
    expect(wash).not.toContain('blur-2xl');
  });
});
