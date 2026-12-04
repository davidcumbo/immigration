/**
 * Shorts — one place for every format rule and tuning number.
 *
 * These are DEFAULTS and client-side ceilings. The authority for anything that gates a
 * write is the database's `shorts_settings` row, which `shorts_get_config()` returns and
 * `useShortsConfig()` merges over these. Validating here as well is a UX decision, not a
 * security one: it lets the composer reject a 4-minute video before spending the user's
 * mobile data, and it keeps the numbers out of a dozen components as magic values.
 */

export const SHORTS_FORMAT = Object.freeze({
  /** Vertical-first. Used to letterbox rather than distort anything that is not 9:16. */
  preferredAspectRatio: 9 / 16,
  maxDurationSeconds: 180,
  recommendedMinSeconds: 15,
  recommendedMaxSeconds: 60,
  maxSourceBytes: 100 * 1024 * 1024,
  /**
   * What may be PICKED, as opposed to uploaded. The video is compressed on the device first,
   * so `maxSourceBytes` (and the server's own limit) apply to the result. A three-minute
   * 1080p camera clip is ~340 MB as shot and ~45 MB once compressed; refusing it at the
   * picker would turn away exactly the video this pipeline exists to make uploadable.
   */
  maxPickBytes: 400 * 1024 * 1024,
  maxWidth: 1080,
  maxHeight: 1920,
  maxFrameRate: 60,
  captionMaxChars: 2000,
  /**
   * Only containers the Worker can actually parse are offered. WebM is excluded on
   * purpose — the server would have to accept a file it cannot verify.
   */
  acceptedMimeTypes: ['video/mp4', 'video/quicktime'] as const,
  acceptAttribute: 'video/mp4,video/quicktime',
});

export const SHORTS_UPLOAD = Object.freeze({
  partBytes: 8 * 1024 * 1024,
  maxParts: 64,
  /** Per-part retries before the whole upload is reported as failed. */
  maxPartAttempts: 4,
  retryBaseDelayMs: 700,
  maxPosterBytes: 1024 * 1024,
  posterQuality: 0.72,
  /** Poster is captured slightly in, since frame zero is often black. */
  posterCaptureAtSeconds: 0.6,
});

/**
 * The DELIVERY PROFILE — what every Short is turned into before it leaves the creator's
 * device, so the feed only ever plays one predictable kind of file: a fast-start,
 * non-fragmented H.264/AAC MP4 that fits 720p at a bitrate a phone on mobile data can pull
 * in real time.
 *
 * These are the encoder's TARGETS. The Worker enforces slightly higher ceilings on the bytes
 * that actually arrive (SHORTS_DELIVERY_PROFILE in worker/shorts.ts) and is the authority:
 * compressing here is a courtesy to the viewer and the uploader's data plan, never a control.
 */
export const SHORTS_DELIVERY = Object.freeze({
  /** The frame is fitted inside this box in whichever orientation it was shot. */
  maxShortSide: 720,
  maxLongSide: 1280,
  maxFrameRate: 30,
  /** Video bitrate for a full 720x1280 frame; smaller frames scale down from it. */
  videoBitrate: 2_000_000,
  minVideoBitrate: 450_000,
  /**
   * A source already at or under this is repackaged without re-encoding: it is small enough,
   * and a second lossy pass would only cost quality. Sits between the encoder target and the
   * Worker's ceiling so a file this code leaves alone is always one the server accepts.
   */
  passthroughMaxBitrate: 2_600_000,
  /** Seconds between key frames. Short, so a swipe into a clip can start decoding at once. */
  keyFrameIntervalSeconds: 2,
});

export const SHORTS_PLAYBACK = Object.freeze({
  /**
   * How many neighbours keep a mounted <video>. Everything outside this window is torn
   * down so a long session does not accumulate dozens of decoders — the single biggest
   * cause of a vertical feed dying on a mid-range Android device.
   *
   * 1, not 2: at 2 a swipe kept FIVE <video> elements alive, and every one of them was
   * allowed to fetch metadata. On ~17 MB source files that is what made a browsing session
   * transfer hundreds of megabytes for a handful of actually-watched Shorts. One card
   * ahead and one behind is all the feed needs to make a swipe feel instant.
   */
  mountWindow: 1,
  /**
   * How far around the active card playback tokens are kept fresh. Wider than
   * `mountWindow` so a swipe lands on a card that is already playable rather than on a
   * spinner waiting for a mint, and still narrow enough that one request covers several
   * cards instead of one request per card.
   */
  tokenWindow: 5,
  /**
   * When a card within `tokenWindow` lacks a token, how far AHEAD of the active card the
   * same request reaches. Every mint request is also a block check against the database on
   * the Worker, and is rate-limited per viewer (600 an hour). Asking only for what had just
   * entered the window made every swipe one request — one id each — so a viewer could swipe
   * themselves into the limit and onto black cards. Filling well ahead makes it one request
   * per page of Shorts instead. 5 behind + 12 ahead stays under the Worker's 30 ids a call.
   */
  tokenFillAhead: 12,
  /**
   * A token is treated as spent this long before its real `exp`. Covers clock skew
   * between the device and the Worker, plus the seconds between minting a token and the
   * <video> element actually requesting the bytes with it.
   */
  tokenSafetyMarginSeconds: 120,
  /**
   * How many cards AHEAD of the active one are allowed to prepare themselves, and they
   * only ever reach `preload="metadata"` — never full video. Exactly one: the card the
   * viewer is about to swipe to. Everything else shows its poster and fetches nothing.
   */
  preloadAhead: 1,
  /** A view only counts after this much continuous playback. Entering the DOM is not a view. */
  meaningfulViewMs: 2000,
  /**
   * Engagement events are sent when the viewer moves on from a Short or the page is hidden,
   * and otherwise at most this often — so a Short is normally ONE write, not one every few
   * seconds. Each call is a transaction on the hottest rows the Shorts have (the Short's own
   * counters, its day's metrics); at 5 s a watched Short cost three to six of them.
   */
  flushIntervalMs: 30_000,
  maxBufferedEvents: 20,
  /** Percent milestones reported once each per short. */
  progressMilestones: [25, 50, 75, 95] as const,
  /**
   * Shorts per feed request. Each For You page is a personalised ranking query that cannot
   * be shared or cached, so a page that lasts longer is fewer of them; the rows themselves
   * are small, and nothing is fetched for a card before it is near (posters, tokens, video).
   */
  feedPageSize: 12,
  /** Session-level dedupe list handed back to the feed RPC; bounded server-side too. */
  maxExcludeIds: 200,
  /**
   * A feed page that has not answered by now is treated as failed, so the viewer gets the
   * retry screen instead of a spinner that only a navigation can leave. A hung Supabase
   * connection has no timeout of its own.
   */
  feedPageTimeoutMs: 15_000,
  /**
   * The mint request's own timeout. iOS suspends an in-flight fetch when the page goes to the
   * background and a dead socket on a Wi-Fi/4G handover can take minutes to fail; without
   * this, the ids of that batch stayed "asked" for ever and their cards stayed black.
   */
  tokenRequestTimeoutMs: 10_000,
  /**
   * When the server's answer carries no usable `ttl`, a token is assumed to live this long
   * from the moment it arrived. The Worker has always sent 1800; this is only the fallback.
   */
  tokenFallbackTtlSeconds: 1800,
  /** An id asked about this long ago with no answer at all is asked again (one re-mint owner). */
  tokenStaleAskingMs: 15_000,
  /**
   * The active card's token watchdog: this long without a token and without a verdict asks
   * the feed for ONE re-mint; the same again and the card gets the retry overlay instead of
   * a spinner nobody can leave. 6 s + 6 s is the "never more than 12 s black" promise.
   */
  tokenStallMs: 6_000,
  /**
   * Re-asks for an id the server could not decide about (a timed-out check, a restarting
   * PostgREST): three attempts, spread out, then the retry button. Each delay is jittered by
   * `tokenBackoffJitter` so a whole audience hit by one incident does not re-mint in lockstep.
   */
  tokenUndecidedBackoffMs: [1000, 3000, 8000] as const,
  tokenBackoffJitter: 0.3,
  /** Automatic re-mints for one id before it is declared stalled (the button takes over). */
  tokenMaxAutomaticRetries: 3,
  /**
   * A refusal is the server's positive answer about one Short (unpublished, blocked, not
   * visible to this viewer) and is not asked again for this long. Shorter than this and a
   * genuinely refused card in a thousand viewers' windows becomes a per-minute database
   * query each; longer and a Short republished while the feed is open never comes back.
   */
  tokenRefusedForMs: 30 * 60_000,
  /**
   * The longest `Retry-After` honoured for automatic mints; the button can always try sooner.
   * A minute, not the hour the per-account limiter names: the Worker sends `Retry-After: 3600`
   * on every 429 of /api/shorts/playback-token whatever is left of its window (anchored at the
   * first mint, so often minutes), and honouring it froze every automatic mint — renewals and
   * new cards alike — for an hour after the limiter had already cleared, where production asked
   * again on the next swipe. A minute still honours in full the 10-s 503 of the mint breaker
   * (docs/shorts-renditions-e-ecra-preto.md A3), and turns a limited viewer into one refused
   * check a minute.
   */
  tokenRetryAfterMaxMs: 60_000,
  /** The one-byte probe that classifies a media failure; a probe that hangs reads as transient. */
  mediaProbeTimeoutMs: 5_000,
  /**
   * The ceiling on one recovery attempt in the player. The probe above has its own timeout,
   * but the recovery lock must be released even if the promise never settles — while it was
   * held, every further error and watchdog tick was ignored and the card never got its
   * message or its button.
   */
  recoveryProbeCeilingMs: 8_000,
  /**
   * `playback_error` telemetry: one event per (Short, reason) per card, and no more than this
   * many per session — a flapping connection must not turn a viewer into a firehose. They
   * ride the card's own batch and never force a flush of their own.
   */
  maxPlaybackErrorsPerSession: 20,
});

export type ShortsSurface = 'for_you' | 'following' | 'page' | 'direct';

export interface ShortsLimits {
  max_duration_seconds: number;
  max_source_bytes: number;
  max_width: number;
  max_height: number;
  max_frame_rate: number;
  caption_max_chars: number;
  upload_ttl_seconds: number;
}

export interface ShortsPublishablePage {
  id: string;
  name: string | null;
  logo_url: string | null;
  category: string | null;
  suspended: boolean;
}

export interface ShortsConfig {
  enabled: boolean;
  publishing_enabled: boolean;
  processing_enabled: boolean;
  sponsored_enabled: boolean;
  limits: ShortsLimits;
  publishable_pages: ShortsPublishablePage[];
  can_moderate: boolean;
}

export const DEFAULT_SHORTS_CONFIG: ShortsConfig = Object.freeze({
  enabled: true,
  publishing_enabled: true,
  processing_enabled: false,
  sponsored_enabled: false,
  limits: {
    max_duration_seconds: SHORTS_FORMAT.maxDurationSeconds,
    max_source_bytes: SHORTS_FORMAT.maxSourceBytes,
    max_width: SHORTS_FORMAT.maxWidth,
    max_height: SHORTS_FORMAT.maxHeight,
    max_frame_rate: SHORTS_FORMAT.maxFrameRate,
    caption_max_chars: SHORTS_FORMAT.captionMaxChars,
    upload_ttl_seconds: 600,
  },
  publishable_pages: [],
  can_moderate: false,
});

/**
 * How a Short's frame sits in the player: whole clip visible inside the canvas, never
 * cropped and never stretched.
 *
 * Owner 2026-12-04: same rule as story author photos — respect the original delimitation
 * (`contain`). A clip that is not 9:16 keeps its proportions; a smaller original is not
 * enlarged past its natural pixels (see `shortFitMediaClass`). Leftover bands are a
 * frosted reflection of the poster (`ShortMediaReflectWash`), not a black letterbox.
 * Every playback surface (player, composer preview, Ads placement) answers through this.
 */
export function shortFitMode(width: number | null, height: number | null): 'cover' | 'contain' {
  void width;
  void height;
  return 'contain';
}

/**
 * Layout classes for the video / poster inside the Shorts canvas.
 *
 * `contain` matches story author photos: centred, `max-width`/`max-height` 100%, intrinsic
 * size otherwise — so the frame never crops and never upscales past natural resolution.
 * `cover` remains available for surfaces that still fill edge-to-edge (e.g. the camera
 * viewfinder).
 */
export function shortFitMediaClass(fit: 'cover' | 'contain' = shortFitMode(null, null)): string {
  if (fit === 'cover') return 'absolute inset-0 h-full w-full object-cover';
  return 'absolute left-1/2 top-1/2 h-auto w-auto max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 object-contain';
}

/** Human-readable duration for a caption row: 42 -> "0:42". */
export function formatShortDuration(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

/** Compact counter for the action rail: 1234 -> "1,2 mil". */
export function formatShortCount(value: number | null | undefined, locale = 'pt'): string {
  const n = Math.max(0, Number(value) || 0);
  if (n < 1000) return String(n);
  const thousands = n / 1000;
  if (n < 1_000_000) {
    const label = locale.startsWith('pt') ? ' mil' : 'K';
    return `${thousands.toFixed(thousands < 10 ? 1 : 0).replace('.', locale.startsWith('pt') ? ',' : '.')}${label}`;
  }
  const millions = n / 1_000_000;
  return `${millions.toFixed(millions < 10 ? 1 : 0).replace('.', locale.startsWith('pt') ? ',' : '.')}M`;
}

/**
 * Splits a source file into part boundaries. Exported so the upload logic and its tests
 * agree on exactly one definition of "which byte range is part N".
 */
export function planUploadParts(sizeBytes: number, partBytes = SHORTS_UPLOAD.partBytes): Array<{ partNumber: number; start: number; end: number }> {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return [];
  const parts: Array<{ partNumber: number; start: number; end: number }> = [];
  let start = 0;
  let partNumber = 1;
  while (start < sizeBytes) {
    const end = Math.min(start + partBytes, sizeBytes);
    parts.push({ partNumber, start, end });
    start = end;
    partNumber++;
  }
  return parts;
}
