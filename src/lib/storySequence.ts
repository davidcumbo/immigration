import { isVideoFile } from './storyVideoUpload';

/** How many photo stories one pick may start — one file each, published as a sequence. */
export const STORY_SEQUENCE_MAX_IMAGES = 20;

export type StorySequencePlan =
  | { ok: true; mode: 'video'; file: File }
  | { ok: true; mode: 'images'; files: File[]; truncated: boolean }
  | { ok: false; key: 'storySequenceEmpty' | 'storySequenceMixed' | 'storySequenceNoImages' };

/**
 * Splits a file-picker result into images, videos and everything else so the composer
 * can refuse a mixed pick before any bytes are prepared.
 */
export function classifyStoryFiles(files: readonly File[]): {
  images: File[];
  videos: File[];
  other: File[];
} {
  const images: File[] = [];
  const videos: File[] = [];
  const other: File[] = [];
  for (const file of files) {
    if (isVideoFile(file) || (file.type || '').startsWith('video/')) videos.push(file);
    else if ((file.type || '').startsWith('image/') || !file.type) images.push(file);
    else other.push(file);
  }
  return { images, videos, other };
}

/**
 * Decides what the story editor should open for a multi-file pick.
 * - One video → video mode (images in the same pick are refused as mixed).
 * - Only images → up to {@link STORY_SEQUENCE_MAX_IMAGES}, in the order the OS gave them.
 * - Empty / only non-media → error.
 */
export function planStorySequence(files: readonly File[]): StorySequencePlan {
  const list = Array.from(files).filter(Boolean);
  if (list.length === 0) return { ok: false, key: 'storySequenceEmpty' };

  const { images, videos, other } = classifyStoryFiles(list);
  // Declared non-media (PDF, …) never joins a story pick.
  const media = [...images, ...videos];
  if (media.length === 0) return { ok: false, key: 'storySequenceNoImages' };

  if (videos.length > 0) {
    if (videos.length > 1 || images.length > 0 || other.length > 0) {
      return { ok: false, key: 'storySequenceMixed' };
    }
    return { ok: true, mode: 'video', file: videos[0]! };
  }

  // Keep OS order; a sequence longer than the ceiling is truncated so the author still
  // gets the first frames they chose instead of an all-or-nothing refusal.
  const truncated = images.length > STORY_SEQUENCE_MAX_IMAGES;
  return {
    ok: true,
    mode: 'images',
    files: images.slice(0, STORY_SEQUENCE_MAX_IMAGES),
    truncated,
  };
}

/**
 * Publish order for a photo sequence so a newest-first tray opens on the first pick
 * and advances through the rest (enqueue last → first; DB timestamps follow).
 */
export function storySequencePublishOrder<T>(slides: readonly T[]): T[] {
  return [...slides].reverse();
}
