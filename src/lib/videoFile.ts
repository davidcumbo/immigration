/**
 * Reading a local video file in the browser: its metadata, and a poster frame.
 *
 * Lifted out of `resumableUpload.ts` (which re-exports all of it, unchanged) so the Ads Manager
 * can use the same code: that module talks to Supabase, and the Manager may not load it
 * (src/ads/shellIsolation.test.ts). Keep this file framework-free — DOM only, no app imports.
 *
 * Nothing here is a security control: what a <video> element reports about a local file is a
 * convenience to fail fast. The Worker re-measures the bytes that arrive.
 */

export interface VideoFileFacts {
  durationSeconds: number;
  width: number;
  height: number;
}

/**
 * The file's duration and dimensions as this browser reads them through a <video> element, or
 * null when it cannot read them (an unsupported codec, a damaged file, 20 s without an answer).
 */
export function readVideoMetadata(file: File): Promise<VideoFileFacts | null> {
  const url = URL.createObjectURL(file);
  return new Promise<VideoFileFacts | null>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const timeout = window.setTimeout(() => {
      resolve(null);
    }, 20000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      resolve({
        durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth,
        height: video.videoHeight,
      });
    };
    video.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    video.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/**
 * Encodes a video element's CURRENT frame as an image blob.
 *
 * WebP first, JPEG second — and the FORMAT IS VERIFIED, not assumed. Safari does not
 * implement `toBlob(..., 'image/webp')`: it ignores the request and silently returns a PNG.
 * That is bad twice over. The server used to reject the unexpected format outright (which
 * made video stories impossible to publish and left every iPhone-posted Short with no
 * thumbnail), and a PNG of a 720px frame routinely blows past `maxBytes`, so even an
 * accepting server would have got nothing. Asking for JPEG explicitly gets a format Safari
 * really does encode, at a size that fits.
 *
 * Exported because a poster is not only captured at upload time: an already-published Short
 * whose poster never landed is repaired by pointing this at the <video> already on screen.
 * The media route is same-origin, so the canvas is not tainted and this works on a playing
 * Short exactly as it does on a local file.
 */
export async function encodePosterFrame(
  video: HTMLVideoElement,
  options: { maxWidth?: number; quality?: number; maxBytes?: number } = {}
): Promise<Blob | null> {
  const { maxWidth = 720, quality = 0.72, maxBytes = 1024 * 1024 } = options;

  const encode = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> =>
    new Promise((resolveBlob) => {
      try {
        canvas.toBlob((blob) => resolveBlob(blob), type, quality);
      } catch {
        resolveBlob(null);
      }
    });

  try {
    const scale = Math.min(1, maxWidth / (video.videoWidth || maxWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((video.videoWidth || maxWidth) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || maxWidth) * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const webp = await encode(canvas, 'image/webp');
    if (webp && webp.type === 'image/webp' && webp.size <= maxBytes) return webp;

    const jpeg = await encode(canvas, 'image/jpeg');
    if (jpeg && jpeg.size <= maxBytes) return jpeg;

    // Last chance: whatever the first attempt produced, if it at least fits. A large-ish
    // PNG poster beats no poster.
    return webp && webp.size <= maxBytes ? webp : null;
  } catch {
    return null;
  }
}

/**
 * Grabs a poster frame as WebP.
 *
 * Two seek attempts, not one: the first steps slightly into the clip because frame zero is
 * very often black, and if that seek or draw fails (some mobile decoders will not paint a
 * seeked frame on the first try) it falls back to frame zero rather than giving up. A
 * black-ish poster still beats none — for a story it IS the thumbnail the whole feed
 * renders, so `turismo_posts.media_url` depends on getting one.
 *
 * Returns null if both attempts fail; the caller decides whether that is fatal.
 */
export function capturePosterFrame(
  file: File,
  options: { maxWidth?: number; captureAtSeconds?: number; quality?: number; maxBytes?: number } = {}
): Promise<Blob | null> {
  const {
    maxWidth = 720,
    captureAtSeconds = 0.6,
    quality = 0.72,
    maxBytes = 1024 * 1024,
  } = options;

  const url = URL.createObjectURL(file);
  return new Promise<Blob | null>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let triedFallback = false;

    const done = (value: Blob | null) => {
      window.clearTimeout(timeout);
      resolve(value);
    };
    const timeout = window.setTimeout(() => done(null), 20000);

    const drawToBlob = () => encodePosterFrame(video, { maxWidth, quality, maxBytes });

    video.onloadedmetadata = () => {
      video.currentTime = Math.min(captureAtSeconds, Math.max(0, (video.duration || 1) / 2));
    };

    video.onseeked = () => {
      void drawToBlob().then((blob) => {
        if (blob) return done(blob);
        // Second and final attempt, at frame zero. Skipped when the first seek was already
        // at (or next to) zero: re-assigning the same currentTime does not fire `seeked`
        // again, so the fallback would just hang until the timeout.
        if (!triedFallback && video.currentTime > 0.05) {
          triedFallback = true;
          video.currentTime = 0;
          return;
        }
        done(null);
      });
    };

    video.onerror = () => done(null);
    video.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}
