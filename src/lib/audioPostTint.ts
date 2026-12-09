/**
 * Stable colour face for an audio feed post.
 *
 * The card player chrome (play / wave / mute) stays on brand tokens; the strip
 * behind it takes a slide-palette colour derived from the post id so stacked
 * voice posts read as different colours without another DB column.
 */
import { SLIDE_THEMES, getSlidePalette, type SlidePalette } from './slideThemes';

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return h;
}

/** Palette for this post's audio face — same colours authors already pick for slides. */
export function audioPostTint(postId: string): SlidePalette {
  const theme = SLIDE_THEMES[hashId(postId) % SLIDE_THEMES.length]!;
  return getSlidePalette(theme.hex);
}
