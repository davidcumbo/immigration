/**
 * Shorts — the <video> elements the feed plays through, and how playback is started.
 *
 * WHY A POOL. iOS grants "may play with sound" to a media ELEMENT, not to the page: it is
 * earned by a tap that plays (or loads) that element, and a freshly created element has not
 * earned it. A feed that renders a new <video> per card therefore loses sound on every
 * swipe — the next card's `play()` is refused, and the viewer is left on a frozen frame
 * with a play button, once per video. Native apps do not have this problem and the big
 * web feeds avoid it the same way this does: a handful of elements are reused for the whole
 * session, and all of them are unlocked inside the one tap that turned the sound on.
 *
 * It is also the cheapest thing for the device: a decoder is expensive to create, and a
 * long session reuses the same few instead of building and tearing down one per card.
 *
 * Nothing here is React — the elements are owned by this module and handed to whichever
 * card is on screen, which is the whole point of them outliving a card.
 */

import { slowLink } from './dataUsage';

const idle: HTMLVideoElement[] = [];
const inUse = new Set<HTMLVideoElement>();
/** Enough for the playing card, the one preloading behind it, and one spare for a swipe back. */
const MAX_IDLE = 3;

let activeElement: HTMLVideoElement | null = null;

function createElement(): HTMLVideoElement {
  const video = document.createElement('video');
  video.playsInline = true;
  // The attribute forms are what older iOS WebViews actually read.
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.muted = true;
  video.preload = 'none';
  video.loop = false;
  return video;
}

/** Hands out an element — a reused, already-unlocked one whenever there is one. */
export function acquireShortVideo(): HTMLVideoElement {
  const video = idle.pop() ?? createElement();
  inUse.add(video);
  return video;
}

/**
 * Takes an element back. Dropping the source and re-running resource selection is what
 * actually aborts a download in flight; pausing alone stops playback but lets the browser
 * finish fetching a clip nobody is watching.
 */
export function releaseShortVideo(video: HTMLVideoElement): void {
  if (!inUse.delete(video)) return;
  if (activeElement === video) activeElement = null;
  try {
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch {
    // An element in a broken state is simply not worth keeping.
    video.remove();
    return;
  }
  video.remove();
  video.muted = true;
  video.className = '';
  video.removeAttribute('style');
  video.removeAttribute('aria-label');
  if (idle.length < MAX_IDLE) idle.push(video);
}

/** The element currently playing for the viewer, so a tap can unmute it synchronously. */
export function setActiveShortVideo(video: HTMLVideoElement | null): void {
  activeElement = video;
}

/**
 * Unlocks the pool for the session. MUST be called synchronously inside a user gesture (a
 * tap on the sound control, the play button or the "tap for sound" hint) — that is the only
 * moment the browser will grant it.
 *
 * Every element is touched inside the gesture: the playing one is unmuted and played, the
 * others are loaded or briefly played, which is what carries the permission onto the cards
 * the viewer has not reached yet. The idle list is topped up first, so the elements the
 * NEXT swipes will use exist to be unlocked now.
 *
 * `muted` is the same gesture without the sound: the play tap on a muted feed. iOS Low
 * Power Mode (and any browser that refuses programmatic play without a gesture) refuses
 * every freshly acquired element until a tap has activated it — one tap per Short, for the
 * whole session, while only the UNMUTED tap used to reach the pool. The muted variant
 * activates the same elements and leaves the sound exactly as the viewer has it.
 */
export function unlockShortVideoSound(options: { muted?: boolean } = {}): void {
  while (idle.length + inUse.size < MAX_IDLE) idle.push(createElement());

  for (const video of idle) {
    try { video.load(); } catch { /* nothing to unlock on a broken element */ }
  }
  for (const video of inUse) {
    if (video === activeElement) continue;
    try {
      const attempt = video.play();
      video.pause();
      attempt?.catch(() => {});
    } catch { /* same */ }
  }
  if (activeElement && !options.muted) {
    activeElement.muted = false;
    // Only nudged if it is already running: a clip the viewer paused stays paused, and
    // unmuting inside the gesture is itself enough to carry the permission.
    if (!activeElement.paused) activeElement.play()?.catch(() => {});
  }
}

export type AutoplayOutcome =
  /** Playing as asked. */
  | 'playing'
  /** The browser refused sound, so it is playing muted instead of not playing at all. */
  | 'playing-muted'
  /** Refused even muted: only a tap can start it. */
  | 'blocked'
  /** Superseded by a newer load/pause, or the media failed — not an autoplay verdict. */
  | 'interrupted';

type Playable = Pick<HTMLVideoElement, 'play' | 'muted'>;

const isAutoplayRefusal = (error: unknown) =>
  (error as { name?: string } | null)?.name === 'NotAllowedError';

/**
 * Starts playback and never dead-ends on an autoplay policy.
 *
 * A refusal to play WITH sound falls back to playing muted — a moving video with a "tap for
 * sound" hint is what the viewer expects, where a frozen first frame reads as a broken
 * feed. Only a refusal of muted playback too is reported as `blocked`.
 *
 * Every other rejection (`AbortError` when a newer load or pause overtook this call,
 * `NotSupportedError` when the media itself failed) is deliberately NOT treated as "the
 * viewer must tap": the caller's own lifecycle or the element's `error` event deals with
 * those, and showing a play button for them is how a stale promise used to pause the feed.
 */
export async function startShortPlayback(video: Playable, wantSound: boolean): Promise<AutoplayOutcome> {
  video.muted = !wantSound;
  try {
    await video.play();
    return 'playing';
  } catch (error) {
    if (!isAutoplayRefusal(error)) return 'interrupted';
    if (!wantSound) return 'blocked';
  }
  video.muted = true;
  try {
    await video.play();
    return 'playing-muted';
  } catch (error) {
    return isAutoplayRefusal(error) ? 'blocked' : 'interrupted';
  }
}

/** Waits before each automatic reload of a clip that errored or stalled; then it gives up and asks. */
export const SHORT_PLAYBACK_RETRY_DELAYS_MS = Object.freeze([400, 1500, 4000]);

/** No forward progress for this long on a clip that should be playing counts as a stall. */
export const SHORT_PLAYBACK_STALL_MS = 12_000;

/** On 2G/3G the next card fetches this much timeline, then stops. */
export const NEXT_CARD_OPENING_SECONDS = 1;

interface ConnectionHints {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

export type NextCardPreload = 'auto' | 'opening' | 'none';

/**
 * How much of the NEXT card may be fetched while the current one plays.
 *
 * One card ahead buffers its opening seconds (`auto`) so arriving does not start that
 * download from nothing. On 2G, 3G, or a slow 4G that buffer is the first second only
 * (`opening`), then the download stops. A viewer who asked to save data, or whose browser
 * sent Save-Data, fetches nothing until they open the card.
 */
export function nextCardPreload(connection: ConnectionHints | undefined, dataSaver = false): NextCardPreload {
  if (dataSaver || connection?.saveData === true) return 'none';
  if (slowLink({ ...connection, saveData: false })) return 'opening';
  return 'auto';
}

/** True once the buffered timeline covers the first second, or the whole clip if it is shorter. */
export function openingSecondBuffered(
  buffered: { length: number; end(index: number): number },
  duration: number,
): boolean {
  let end = 0;
  const ranges = buffered.length;
  for (let i = 0; i < ranges; i += 1) {
    const at = buffered.end(i);
    if (Number.isFinite(at) && at > end) end = at;
  }
  if (end >= NEXT_CARD_OPENING_SECONDS) return true;
  return Number.isFinite(duration) && duration > 0 && duration < NEXT_CARD_OPENING_SECONDS && end + 0.05 >= duration;
}

/** TTFF rating for dashboards (privacy-safe ms only — no short id). */
export function rateShortTtff(ms: number): 'good' | 'needs-improvement' | 'poor' {
  if (ms <= 800) return 'good';
  if (ms <= 2000) return 'needs-improvement';
  return 'poor';
}
