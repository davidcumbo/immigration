/**
 * Stable colour face + mute control for an audio feed post.
 *
 * The strip behind the player takes a background from a large dedicated palette
 * (50+), hashed from the post id. The speaker/mute button takes a second hashed
 * fill so neighbouring voice posts differ on both the face and the speaker.
 * Play stays on the brand accent. No yellow/gold and no bright decorative red.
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

/**
 * Solid mute-button fills — mid-saturation so the speaker reads as a control,
 * hashed separately from the face so the two colours diverge on each post.
 */
export const AUDIO_MUTE_FILLS: readonly string[] = [
  '#1d9bf0', '#1a8cd8', '#2A9D8F', '#00ba7c', '#3D8B6E', '#5B8DEF',
  '#6C63FF', '#5E4B8B', '#7A6BB5', '#8E6B9E', '#A05A8C', '#C45B8A',
  '#B85C7A', '#9B6B5A', '#8A5340', '#6B8E6B', '#4A7C6F', '#3A6B7C',
  '#2F5D7A', '#456B8C', '#5A7A9A', '#6A8A7A', '#7A9B6A', '#5C8A5C',
  '#4A7A8A', '#3F6A8A', '#5865A8', '#6B5B95', '#7D6A8A', '#8A6B7A',
  '#2E8B7A', '#1F7A6A', '#3A8A9A', '#4A9AAA', '#5A6A9A', '#6A7AAA',
  '#7A5A8A', '#8A6A9A', '#4A8A6A', '#5A9A7A', '#3A7A9A', '#2A6A8A',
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

/** Mute/speaker fill for this post — hashed across {@link AUDIO_MUTE_FILLS}. */
export function audioMuteTint(postId: string): SlidePalette {
  const hex = AUDIO_MUTE_FILLS[(hashId(postId) ^ 0x9e3779b9) % AUDIO_MUTE_FILLS.length]!;
  return getSlidePalette(hex);
}
