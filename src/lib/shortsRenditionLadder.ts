/**
 * The Shorts rendition ladder — the one place the labels, the encoder targets and the
 * "which file plays first" rule are written down. Pure data and pure functions, no DOM, no
 * Worker APIs: the Worker (pre-warm, upload checks), the transcode agent's contract and the
 * player (rendition choice) all import THIS module, so a change here changes all of them at
 * once and a test can pin that they agree.
 *
 * Labels are the NOMINAL short side of the frame. A source smaller than a label is never
 * upscaled — the file keeps the source's size and only the label is nominal — which is why
 * nothing below ever orders renditions by label: order by the real frame area.
 */

export const RENDITION_LABELS = ['360p', '540p', '720p'] as const;
export type RenditionLabel = (typeof RENDITION_LABELS)[number];

/** What the ffmpeg agent is asked to produce per label (bits per second). */
export const RENDITION_LADDER: Readonly<Record<RenditionLabel, {
  shortSide: number;
  videoBitrate: number;
  maxRate: number;
  bufSize: number;
  crf: number;
  audioBitrate: number;
}>> = {
  '360p': { shortSide: 360, videoBitrate: 500_000, maxRate: 650_000, bufSize: 1_300_000, crf: 26, audioBitrate: 64_000 },
  '540p': { shortSide: 540, videoBitrate: 1_000_000, maxRate: 1_300_000, bufSize: 2_600_000, crf: 24, audioBitrate: 96_000 },
  '720p': { shortSide: 720, videoBitrate: 2_000_000, maxRate: 2_400_000, bufSize: 4_800_000, crf: 23, audioBitrate: 128_000 },
};

/**
 * The file names a Short may carry under shorts/final/{id}/: the phone's own upload
 * (video.mp4, or the 2026-10-05 backfill's video-v2.mp4), and the agent's renditions with
 * an optional version suffix — a rendition is never overwritten in place, because the edge
 * cache is keyed on the path for a day.
 */
export const SHORT_RENDITION_FILE_RE = /^video(-v\d+|-(360|540|720)p(-v\d+)?)?\.mp4$/;

/** One playable file of a Short, as the mint response and the facts cache carry it. */
export interface ShortRendition {
  /** 'source' for the phone's upload, otherwise a ladder label. */
  label: 'source' | RenditionLabel;
  /** Basename under shorts/final/{id}/, e.g. video-540p.mp4. */
  file: string;
  width: number;
  height: number;
  bytes: number;
  /** Whole-file average, bits per second. */
  bitrate: number;
}

export function isRenditionLabel(value: unknown): value is RenditionLabel {
  return typeof value === 'string' && (RENDITION_LABELS as readonly string[]).includes(value);
}

/** Smallest frame first. Ties (same area) go to the lower bitrate. */
export function sortRenditionsByArea<T extends Pick<ShortRendition, 'width' | 'height' | 'bitrate'>>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => (a.width * a.height - b.width * b.height) || (a.bitrate - b.bitrate));
}

/**
 * Which file plays before anything about the network is known — the very first Short of a
 * session, and every Short on browsers without the Network Information API (Safari).
 * The second-lightest rendition: light enough to start fast on a weak link, sharp enough
 * not to look broken on a good one. With only one file there is no choice; with none the
 * caller falls back to the row's video_path.
 *
 * The Worker's pre-warm uses the SAME rule, so the object it puts in the colo cache is the
 * one the player asks for a moment later.
 */
export function coldStartRendition<T extends Pick<ShortRendition, 'width' | 'height' | 'bitrate'>>(list: readonly T[]): T | null {
  if (list.length === 0) return null;
  const sorted = sortRenditionsByArea(list);
  return sorted[Math.min(1, sorted.length - 1)];
}

/** The sharpest file — what video_path points at once a 'full' transcode finishes. */
export function largestRendition<T extends Pick<ShortRendition, 'width' | 'height' | 'bitrate'>>(list: readonly T[]): T | null {
  if (list.length === 0) return null;
  const sorted = sortRenditionsByArea(list);
  return sorted[sorted.length - 1];
}

/**
 * The labels the agent is asked for, from the MEASURED source frame. Never above the source:
 * a 540-wide phone upload gets 360p and 540p (the 540p is nominal — same frame, re-encoded);
 * a source under 360 still gets one '360p' file at its own size, so every Short ends with at
 * least one server rendition the player can fall to.
 */
export function wantedLabelsFor(sourceWidth: number, sourceHeight: number): RenditionLabel[] {
  const shortSide = Math.min(sourceWidth, sourceHeight);
  const fits = RENDITION_LABELS.filter((label) => RENDITION_LADDER[label].shortSide <= shortSide);
  return fits.length > 0 ? fits : ['360p'];
}
