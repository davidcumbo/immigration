/**
 * Stable colour face for an audio feed post.
 *
 * The card player chrome (play / wave / mute) stays on brand tokens; the strip
 * behind it takes a background from a large dedicated palette (50+), hashed from
 * the post id, so stacked voice posts rarely repeat a colour. No yellow/gold and
 * no bright decorative red (platform brand rules); muted editorial hues only.
 */
import { getSlidePalette, type SlidePalette } from './slideThemes';

/**
 * 56 muted face colours — blues, teals, greens, purples, roses, greys, browns,
 * creams. Enough that a dense feed of voice posts keeps looking varied.
 */
export const AUDIO_POST_BACKGROUNDS: readonly string[] = [
  // Blues / navy
  '#1B4551', '#16243F', '#1A3358', '#243B55', '#0F2C4C', '#1E3A5F',
  '#274060', '#163A5F', '#2C4A6E', '#1F4E79',
  // Teal / cyan-dark
  '#1A4A4A', '#134040', '#1C5353', '#0E3D3D', '#215E5E', '#174848',
  '#2A6363', '#0C3838',
  // Greens
  '#1D3A2E', '#3A4028', '#1A3328', '#24402F', '#2F4A35', '#163028',
  '#354F2C', '#223C2A', '#2A4630',
  // Purples / indigo
  '#33254A', '#2A1F45', '#3B2A55', '#251C40', '#46315F', '#2F2550',
  '#3E2E58', '#1F1838',
  // Roses / mauve (muted — not neon pink)
  '#4A1F2B', '#3F2436', '#4A3040', '#35202E', '#553244', '#402833',
  // Browns / coffee / terracotta (muted earth, not bright red)
  '#3D2B22', '#7A3F2D', '#4A3228', '#5C4033', '#6B4A38', '#2E221C',
  '#8A5340', '#4F3830',
  // Graphite / slate
  '#2A2C31', '#23252A', '#34363C', '#1C1E22', '#3A3C42', '#2E3036',
  // Light cream / sand / mist (still AA with black ink via getSlidePalette)
  '#F5EFE1', '#E9DEC9', '#EFE6D6', '#E4E8ED', '#D9E0E8', '#E8E2D8',
] as const;

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return h;
}

/** Palette for this post's audio face — hashed across {@link AUDIO_POST_BACKGROUNDS}. */
export function audioPostTint(postId: string): SlidePalette {
  const hex = AUDIO_POST_BACKGROUNDS[hashId(postId) % AUDIO_POST_BACKGROUNDS.length]!;
  return getSlidePalette(hex);
}
