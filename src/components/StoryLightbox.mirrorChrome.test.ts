/**
 * Story viewer: reflective wash fills the card edge to edge, but always under the
 * sharp media and chrome (avatar, name, captions, actions) — never painted over them.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, './StoryLightbox.tsx'), 'utf8');
const wash = readFileSync(join(here, './media/ReflectiveMediaWash.tsx'), 'utf8');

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

  it('pins the reflective wash under the sharp media and chrome', () => {
    expect(wash).toContain('absolute inset-0 z-0 isolate overflow-hidden');
    expect(wash).toContain('data-testid="reflective-media-wash-root"');
    expect(source).toContain('z-20 flex items-start justify-between');
    expect(source).toContain('bottom-[4.75rem] z-20');
  });

  it('mirrors vertically into top/bottom leftover bands only (letterbox)', () => {
    expect(wash).toContain('data-testid="reflective-media-wash-top"');
    expect(wash).toContain('data-testid="reflective-media-wash-bottom"');
    expect(wash).toContain('scaleY(-1)');
    expect(wash).toContain('origin-top');
    expect(wash).toContain('origin-bottom');
    expect(wash).toContain('letterbox');
    expect(wash).toContain('blur-[12px]');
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
