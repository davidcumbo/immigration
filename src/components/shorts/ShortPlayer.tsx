import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { SHORTS_PLAYBACK, shortFitMode } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortEngagementEvent, ShortPlaybackToken } from '../../lib/shortsClient';
import { classifyShortMediaFailure, recordShortEngagement, shortMediaUrl } from '../../lib/shortsClient';
import { cn } from '../../lib/utils';

interface ShortPlayerProps {
  short: ShortFeedItem;
  token: ShortPlaybackToken | undefined;
  /** The whole mint request failed — retryable, and offered with a button. */
  tokenFailed?: boolean;
  /** The server looked at this specific short and declined to mint: it will not recover. */
  tokenRefused?: boolean;
  onRetryToken?: () => void;
  onPlaybackError?: (shortId: string) => void;
  /** Exactly one card in the feed is active; everything else is paused and silent. */
  isActive: boolean;
  /** Near the viewport: keep the element mounted and let it fetch metadata only. */
  isNear: boolean;
  /**
   * The card the viewer is about to reach. It is the ONLY inactive card allowed to touch
   * the network, and even then only for metadata — see the `preload` attribute below.
   */
  isNext?: boolean;
  /** Only for the <video> element's own `muted` attribute — the toggle button lives in
      ShortCard's action rail now, right above the like button. */
  muted: boolean;
  surface: ShortsSurface;
  onFirstMeaningfulView?: (shortId: string) => void;
  /**
   * External pause request — used by overlays that temporarily take focus over the video
   * (comment sheet, Path drawer, report modal). When true the video pauses without
   * changing `isActive`, so the resume path is a clean flip back to `false` rather than a
   * full deactivate/reactivate cycle. Deliberately additive to the existing
   * `isActive`-driven lifecycle: `isActive && !pauseOverride` is the play condition.
   */
  pauseOverride?: boolean;
  /**
   * The video reached its end. Provided by a feed that has somewhere to go next, which
   * uses it to advance; omitted by single-Short surfaces, where the player falls back to
   * replaying in place rather than leaving the viewer on a finished, frozen frame.
   */
  onPlaybackComplete?: () => void;
}

/**
 * One Short. Owns its <video> element, its playback lifecycle and its telemetry.
 *
 * Two things here are load-bearing for mobile performance:
 *
 *  1. The <video> only gets a `src` when the card is near the viewport, and the src is
 *     removed again when it leaves. Leaving twenty sources attached is what makes a
 *     vertical feed die on a mid-range Android — each one holds a decoder and a buffer.
 *  2. `preload` is never "auto" for an inactive card. Neighbours fetch metadata (a few KB
 *     and the poster), not video. Downloading the next twenty clips would be both slow and
 *     expensive on the mobile data plans this platform's users are actually on.
 *
 * Telemetry is buffered and flushed on an interval, so watching a video costs at most one
 * request every few seconds — never one per second, and never one per frame.
 */
export function ShortPlayer({
  short,
  token,
  tokenFailed,
  tokenRefused,
  onRetryToken,
  onPlaybackError,
  isActive,
  isNear,
  isNext,
  muted,
  surface,
  onFirstMeaningfulView,
  pauseOverride = false,
  onPlaybackComplete,
}: ShortPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [paused, setPaused] = useState(false);
  // `Save-Data` is a header the viewer's browser sets when they have asked for reduced data
  // use. Read once — it does not change mid-session — and behind optional chaining, since
  // `connection` is absent on Safari and Firefox.
  const prefersReducedData = useRef(
    typeof navigator !== 'undefined' &&
    Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData)
  ).current;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // The media itself answered 404 — the only failure that genuinely means "gone", as
  // opposed to an authorization that aged out.
  const [missing, setMissing] = useState(false);

  // --- Telemetry buffer ----------------------------------------------------------------
  const bufferRef = useRef<ShortEngagementEvent[]>([]);
  const milestonesRef = useRef<Set<number>>(new Set());
  const countedViewRef = useRef(false);
  const impressionRef = useRef(false);
  const maxWatchMsRef = useRef(0);

  const flush = useCallback(() => {
    if (bufferRef.current.length === 0) return;
    const events = bufferRef.current.splice(0, bufferRef.current.length);
    void recordShortEngagement(short.id, events, surface);
  }, [short.id, surface]);

  const push = useCallback((event: ShortEngagementEvent) => {
    bufferRef.current.push(event);
    if (bufferRef.current.length >= SHORTS_PLAYBACK.maxBufferedEvents) flush();
  }, [flush]);

  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(flush, SHORTS_PLAYBACK.flushIntervalMs);
    return () => {
      window.clearInterval(id);
      flush();
    };
  }, [isActive, flush]);

  // A card that scrolls past without ever becoming active is still an impression — that
  // is exactly the "shown but skipped" signal the ranking needs to demote weak content.
  useEffect(() => {
    if (!isNear || impressionRef.current) return;
    impressionRef.current = true;
    push({ type: 'impression' });
  }, [isNear, push]);

  const videoUrl = shortMediaUrl(short.id, short.master_manifest_path ?? short.video_path, token);
  const posterUrl = shortMediaUrl(short.id, short.poster_path, token);
  const isHls = short.playback_type === 'hls' && !!short.master_manifest_path;
  const fit = shortFitMode(short.width, short.height);

  // A refreshed token changes videoUrl but not the <video> element's identity, so a
  // previous failure (typically the old token expiring) must be cleared here — otherwise
  // the "could not play" message would survive a token that now actually works.
  useEffect(() => {
    setFailed(false);
    setMissing(false);
    setReady(false);
  }, [videoUrl]);

  /**
   * Classifies the failure before deciding what to tell the viewer.
   *
   * An expired token (403) is recoverable and must never be reported as a missing video —
   * the feed is asked for a fresh one and the retried URL replaces this one. A 404 is the
   * only case where the media genuinely is not there any more.
   */
  const handleMediaError = useCallback(() => {
    if (!videoUrl) {
      setFailed(true);
      return;
    }
    void classifyShortMediaFailure(videoUrl).then((reason) => {
      if (reason === 'missing') {
        setMissing(true);
        setFailed(true);
        return;
      }
      setFailed(true);
      // 'expired' and 'transient' both warrant one fresh token; the feed bounds the retry
      // to a single attempt per short, so a genuinely broken clip settles on the message.
      onPlaybackError?.(short.id);
    });
  }, [videoUrl, onPlaybackError, short.id]);

  // --- Playback lifecycle --------------------------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!isActive || pauseOverride) {
      video.pause();
      // Rewind only on true inactivity — a pauseOverride (e.g. Path drawer open on this
      // exact short) is TEMPORARY, and the viewer expects to resume from where the video
      // was when they closed the overlay.
      if (!isActive && video.currentTime > 0) video.currentTime = 0;
      setPaused(false);
      // Pausing stops PLAYBACK; it does not stop the browser finishing the download it
      // already started. For a card that is no longer next in line, re-running resource
      // selection with preload="none" is what actually aborts those bytes — without it a
      // fast scroll leaves several full-size clips downloading for Shorts nobody will
      // watch, which is the other half of the wasted-bandwidth problem.
      // `readyState > 0` means the element actually holds media it fetched; reloading one
      // that never started would be pointless churn.
      if (!isNext && video.readyState > 0) video.load();
      return;
    }

    let cancelled = false;
    const play = async () => {
      try {
        await video.play();
        if (!cancelled) setPaused(false);
      } catch {
        // Autoplay refusal is normal on iOS/Safari when the video is not muted, and on
        // any browser before the first user gesture. Show the play affordance rather than
        // pretending playback started.
        if (!cancelled) setPaused(true);
      }
    };
    void play();
    return () => { cancelled = true; };
  }, [isActive, isNext, pauseOverride, videoUrl]);

  // Leaving the tab (or backgrounding the app) must stop audio and stop burning data.
  useEffect(() => {
    const onVisibility = () => {
      const video = videoRef.current;
      if (!video) return;
      if (document.hidden) {
        video.pause();
        flush();
      } else if (isActive && !paused) {
        void video.play().catch(() => setPaused(true));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [isActive, paused, flush]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isActive) return;
    const watchMs = Math.round(video.currentTime * 1000);
    if (watchMs > maxWatchMsRef.current) maxWatchMsRef.current = watchMs;

    if (!countedViewRef.current && watchMs >= SHORTS_PLAYBACK.meaningfulViewMs) {
      countedViewRef.current = true;
      push({ type: 'view', watch_ms: watchMs });
      onFirstMeaningfulView?.(short.id);
    }

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const percent = Math.min(100, Math.round((video.currentTime / duration) * 100));
    for (const milestone of SHORTS_PLAYBACK.progressMilestones) {
      if (percent >= milestone && !milestonesRef.current.has(milestone)) {
        milestonesRef.current.add(milestone);
        push({ type: 'watch', watch_ms: watchMs, percent: milestone });
      }
    }
  }, [isActive, push, short.id, onFirstMeaningfulView]);

  const handleEnded = useCallback(() => {
    const video = videoRef.current;
    push({ type: 'completed', watch_ms: maxWatchMsRef.current, percent: 100 });

    // Finishing a Short advances to the next one. The feed owns the scroll, so it hands
    // this player the move; a surface with no next card (a single-Short viewer) passes
    // nothing and keeps the old behaviour of replaying in place instead of dead-ending.
    if (onPlaybackComplete) {
      onPlaybackComplete();
      return;
    }

    if (!video) return;
    // A replay is reported so the ranking can reward genuinely re-watchable content, but
    // the server only ever counts the viewer's BEST watch, so looping cannot be used to
    // inflate watch time.
    push({ type: 'replayed' });
    milestonesRef.current.clear();
    video.currentTime = 0;
    void video.play().catch(() => setPaused(true));
  }, [push, onPlaybackComplete]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(() => setPaused(false)).catch(() => setPaused(true));
    } else {
      video.pause();
      setPaused(true);
    }
  }, []);

  // Flush whatever is buffered when this card unmounts, so a fast scroll away does not
  // silently drop the watch data it just produced.
  useEffect(() => () => flush(), [flush]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {isNear && videoUrl && !failed ? (
        <video
          ref={videoRef}
          className={cn('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')}
          // The bandwidth control. Only the ACTIVE card may fetch video data; the single
          // card the viewer is about to reach stops at metadata so the swipe into it is
          // instant; every other mounted card fetches nothing at all and shows its poster.
          //
          // "metadata" for all neighbours (the previous behaviour) meant four extra range
          // requests per swipe against ~17 MB objects, which is where a browsing session's
          // hundreds of wasted megabytes came from. Save-Data drops even the next card's
          // metadata: on a metered connection, being ready to swipe is not worth the bytes.
          preload={isActive ? 'auto' : (isNext && !prefersReducedData ? 'metadata' : 'none')}
          playsInline
          muted={muted}
          loop={false}
          poster={posterUrl ?? undefined}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onCanPlay={() => setReady(true)}
          onError={handleMediaError}
          aria-label={short.caption || `Short de ${short.page_name ?? 'uma página'}`}
        >
          {/*
            Native HLS (Safari/iOS) plays a manifest directly. Other browsers need an MSE
            library, which this app deliberately does not ship yet — nothing produces HLS
            until a transcoder exists, so `playback_type` is 'mp4' for every real row and
            this source never renders. See worker/shorts.ts PROVIDER NOTE.
          */}
          <source src={videoUrl} type={isHls ? 'application/vnd.apple.mpegurl' : 'video/mp4'} />
        </video>
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-black">
          {posterUrl ? (
            <img
              src={posterUrl}
              alt=""
              aria-hidden="true"
              className={cn('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')}
            />
          ) : null}
        </div>
      )}

      {/*
        Every non-playing state that leaves the card showing nothing but a poster gets an
        explicit reason here, rather than the silent black rectangle this used to leave
        behind. Gated on `!videoUrl`: `tokenFailed` in particular is a feed-wide flag (one
        failed mint request can cover several ids at once), and without this guard it would
        overlay an error message on top of a NEIGHBOURING card whose own token is perfectly
        valid and already playing. `tokenRefused` and the media-level `failed` do not
        recover on their own; `tokenFailed` offers a retry because the same request usually
        succeeds a moment later (a dropped connection, a rate limit, a cold Worker).
      */}
      {!videoUrl && tokenRefused ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-white/80">
            Este Short já não está disponível.
          </p>
        </div>
      ) : !videoUrl && tokenFailed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-white/80">
            Não foi possível carregar este vídeo.
          </p>
          {onRetryToken && (
            <button
              type="button"
              onClick={onRetryToken}
              className="rounded-full border border-white/40 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              Tentar novamente
            </button>
          )}
        </div>
      ) : missing ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-white/80">
            Este vídeo já não está disponível.
          </p>
        </div>
      ) : failed ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-white/80">
            Não foi possível reproduzir este vídeo.
          </p>
        </div>
      ) : null}

      {/* Buffering indicator, only while the active card genuinely has nothing to show and
          is still expected to — not while a refused/failed token has already explained why
          there is nothing to see. */}
      {isActive && !ready && !failed && !(!videoUrl && tokenRefused) && !(!videoUrl && tokenFailed) && (videoUrl || isNear) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/30 border-t-white/90" />
        </div>
      )}

      {/* Pausing is the CENTRE of the frame only — the patch of screen the play button
          itself occupies — not the whole video. Tapping anywhere else (to read the
          caption, to reach for a control, or just resting a thumb while watching) no
          longer stops playback, which is the behaviour this surface is modelled on.
          Rendered whether or not it is paused, so the same target both pauses and
          resumes; only the dimming and the glyph appear once it is actually paused. */}
      {isActive && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={paused ? 'Reproduzir' : 'Pausar'}
          className="absolute left-1/2 top-1/2 flex h-24 w-24 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {paused && (
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-white/10 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.35)] backdrop-blur-xl">
              <Play size={28} className="translate-x-0.5 text-white" fill="currentColor" />
            </span>
          )}
        </button>
      )}

    </div>
  );
}

export default ShortPlayer;
