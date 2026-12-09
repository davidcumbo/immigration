/**
 * Deleting a story must rewrite the strip cache immediately — invalidation alone
 * does nothing while the strip is aggregator-seeded (mayFetch: false).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const lightbox = readFileSync(join(here, './StoryLightbox.tsx'), 'utf8');
const coverflow = readFileSync(join(here, './StoriesCoverflow.tsx'), 'utf8');

describe('story delete — instant strip remove', () => {
  it('cache-writes the strip and ranking out, then closes (no strip invalidate wait)', () => {
    expect(lightbox).toContain('markStoryRemovedFromStrip');
    expect(lightbox).toContain('removeStoryFromStrip');
    expect(lightbox).toContain('removeStoryFromRanking');
    expect(lightbox).toContain('onClose()');
    expect(lightbox).not.toContain("invalidateQueries({ queryKey: ['turismo-stories-strip'] })");
  });

  it('coverflow drops session-deleted ids even if a stale RPC still returns them', () => {
    expect(coverflow).toContain('isStoryRemovedFromStrip');
  });
});
