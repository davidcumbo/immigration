/**
 * YouTube, as the platform uses it.
 *
 * The only thing ever taken from a YouTube link is the video's 11-character id, checked
 * against YouTube's own alphabet. Everything the app shows — the thumbnail, the player, the
 * canonical link it stores — is rebuilt from that id on hosts the CSP already names
 * (img-src i.ytimg.com, frame-src www.youtube.com). Nothing the author typed reaches an
 * attribute as it was typed.
 *
 * Weight: a YouTube player is close to a megabyte of script per video. The app shows a
 * thumbnail (a few kilobytes) everywhere and creates a player only when someone presses
 * play (components/video/YouTubePlayer).
 */

import { getYouTubeId } from './utils';

/**
 * What a list of videos hands the video page it opens (router state): enough to show the
 * player and the title at once — and to start playing, since the viewer just chose it —
 * while the post itself is still on its way (PostPage).
 */
export interface VideoWatchState {
  video?: { youtubeUrl: string; title: string | null; autoplay?: boolean };
}

/**
 * The longest title a video post's composer takes. The database allows more (500, the text
 * safety trigger); this keeps titles to what reads well in two lines of a video list.
 */
export const VIDEO_POST_TITLE_MAX = 150;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'youtube-nocookie.com']);

/**
 * The video id in a YouTube link — `watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`,
 * on www., m. or music. — or null. Strict: any other host is not a YouTube link.
 */
export function parseYouTubeLink(input: string | null | undefined): string | null {
  const raw = (input ?? '').trim();
  if (!raw || raw.length > 2048 || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(?:www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = url.pathname.split('/')[1] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/)?.[1] ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/**
 * The id of a STORED post's video. Strict parsing first; posts written before it are read
 * with the old pattern too, but only an id in YouTube's alphabet is ever returned.
 */
export function youtubeIdOf(stored: string | null | undefined): string | null {
  const strict = parseYouTubeLink(stored);
  if (strict) return strict;
  const legacy = stored ? getYouTubeId(stored) : null;
  return legacy && VIDEO_ID.test(legacy) ? legacy : null;
}

/** The one form a video link is stored in. */
export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

/**
 * YouTube's own still of the video. `mq` is 320×180 (16:9, ~10 kB) for lists; `hq` is
 * 480×360 with the picture letterboxed inside 4:3 — shown `object-cover` in a 16:9 box the
 * bars fall outside it exactly. Both always exist, unlike the larger sizes.
 */
export function youtubeThumbnail(id: string, size: 'mq' | 'hq' = 'hq'): string {
  return `https://i.ytimg.com/vi/${id}/${size}default.jpg`;
}

/** `srcset` for a thumbnail that may be shown small or wide. */
export function youtubeThumbnailSrcSet(id: string): string {
  return `${youtubeThumbnail(id, 'mq')} 320w, ${youtubeThumbnail(id, 'hq')} 480w`;
}

/**
 * The embedded player. Pressing play is what creates it, so it starts playing at once; no
 * related videos from other channels at the end; no annotations; inline on iPhone.
 */
export function youtubeEmbedUrl(id: string, options: { autoplay?: boolean } = {}): string {
  const params = new URLSearchParams({
    rel: '0',
    playsinline: '1',
    iv_load_policy: '3',
    modestbranding: '1',
  });
  if (options.autoplay) params.set('autoplay', '1');
  return `https://www.youtube.com/embed/${id}?${params.toString()}`;
}
