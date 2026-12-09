/**
 * The shape every uploaded image is framed to, keyed by the surface that displays it.
 *
 * Each preset is the *display* geometry of its surface, not a storage preference: the
 * avatar preset is 1:1 because avatars render in a circle, the story preset is 9:16
 * because the lightbox is a phone screen. Keeping them in one table is what makes
 * "an avatar is square" a single fact instead of a number retyped at each of the four
 * call sites that upload one.
 *
 * Owner (2026-12-09): the "Organizar & Cortar Imagem" modal opens ONLY for the
 * member's profile avatar and profile cover (cartaz / poster). Every other upload
 * — chat, stories, documents, news covers, accommodations — goes straight to
 * compress + store. Presets below still describe display geometry for callers that
 * used to crop; `useImageCropper` ignores any name outside `PROFILE_CROP_PRESETS`.
 */
export type CropAspect = number | 'original';

export interface ImageCropPreset {
  aspectRatio: CropAspect;
  /** Output box for a fixed-ratio preset. Ignored when `aspectRatio` is 'original'. */
  targetWidth?: number;
  targetHeight?: number;
  /** Longest edge kept for an 'original' preset, so a 12MP phone photo still shrinks. */
  maxDimension?: number;
}

export const IMAGE_CROP_PRESETS = {
  /** Profile pictures, business logos, specialist logos — always rendered in a circle or a square tile. */
  avatar: { aspectRatio: 1, targetWidth: 500, targetHeight: 500 },

  /** DV lottery application photo. 600x600 is the official requirement, not a design choice. */
  dvPhoto: { aspectRatio: 1, targetWidth: 600, targetHeight: 600 },

  /** News covers, business/specialist covers, market item covers — every `aspect-video` container. */
  cover: { aspectRatio: 16 / 9, targetWidth: 1200, targetHeight: 675 },

  /** The wide 2:1 strip used for a journey step's header. */
  banner: { aspectRatio: 2 / 1, targetWidth: 1400, targetHeight: 700 },

  /** Accommodation photos: 4:3 fills the `h-64` card and still reads whole in the object-contain gallery. */
  accommodation: { aspectRatio: 4 / 3, targetWidth: 1440, targetHeight: 1080 },

  /** Full-bleed feed ad card. 4:5 survives both the 640x600 desktop card and the taller mobile one. */
  feedAd: { aspectRatio: 4 / 5, targetWidth: 1080, targetHeight: 1350 },

  /** Stories and publicity screens — the vertical phone frame. */
  story: { aspectRatio: 9 / 16, targetWidth: 1080, targetHeight: 1920 },

  /** The "cartaz" behind a user or specialist profile: a full-height backdrop, never a wide banner. */
  poster: { aspectRatio: 9 / 16, targetWidth: 1080, targetHeight: 1920 },

  /** Chat attachments render at their natural aspect, so only reframing and trimming apply. */
  chatImage: { aspectRatio: 'original', maxDimension: 1600 },

  /** Journey documents are read by a human and by the AI analyser — keep every pixel that matters. */
  document: { aspectRatio: 'original', maxDimension: 2400 },
} satisfies Record<string, ImageCropPreset>;

export type ImageCropPresetName = keyof typeof IMAGE_CROP_PRESETS;

/**
 * Only these named presets may open the organise/crop modal. Profile avatar (circle)
 * and profile cover / cartaz (poster). A custom preset object never opens it.
 */
export const PROFILE_CROP_PRESETS = ['avatar', 'poster'] as const satisfies readonly ImageCropPresetName[];

export function isProfileCropPreset(
  preset: ImageCropPresetName | ImageCropPreset,
): preset is (typeof PROFILE_CROP_PRESETS)[number] {
  return typeof preset === 'string' && (PROFILE_CROP_PRESETS as readonly string[]).includes(preset);
}

/**
 * "16:9", "1:1", "9:16" — derived from the output box so the badge in the cropper can
 * never drift from the pixels it actually writes. Digits and a colon read the same in
 * all four supported languages, so this needs no translation.
 */
export function cropRatioLabel(preset: ImageCropPreset): string | null {
  if (preset.aspectRatio === 'original') return null;
  const width = preset.targetWidth;
  const height = preset.targetHeight;
  if (!width || !height) return null;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(width, height) || 1;
  return `${width / divisor}:${height / divisor}`;
}
