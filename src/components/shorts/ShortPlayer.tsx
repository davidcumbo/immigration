import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Volume2, VolumeX } from 'lucide-react';
import { SHORTS_PLAYBACK, shortFitMode } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortEngagementEvent, ShortPlaybackToken } from '../../lib/shortsClient';
import { recordShortEngagement, shortMediaUrl } from '../../lib/shortsClient';
import { cn } from '../../lib/utils';

interface ShortPlayerProps {
  short: ShortFeedItem;
  token: ShortPlaybackToken | undefined;
  /** Exactly one card in the feed is active; everything else is paused and silent. */
  isActive: boolean;
  /** Near the viewport: keep the element mounted and let it fetch metadata only. */
  isNear: boolean;
  muted: boolean;
  onToggleMuted: () => void;
  surface: ShortsSurface;
  onFirstMeaningfulView?: (shortId: string) => void;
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
  isActive,
  isNear,
  muted,
  onToggleMuted,
  surface,
  onFirstMeaningfulView,
}: ShortPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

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

  // --- Playback lifecycle --------------------------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!isActive) {
      video.pause();
      // Rewind so returning to a short starts it again rather than resuming a stale
      // position the viewer has long forgotten.
      if (video.currentTime > 0) video.currentTime = 0;
      setPaused(false);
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
  }, [isActive, videoUrl]);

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
    if (!video) return;
    // Shorts loop. A replay is reported so the ranking can reward genuinely re-watchable
    // content, but the server only ever counts the viewer's BEST watch, so looping cannot
    // be used to inflate watch time.
    push({ type: 'replayed' });
    milestonesRef.current.clear();
    video.currentTime = 0;
    void video.play().catch(() => setPaused(true));
  }, [push]);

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
          // Only the active card is allowed to fetch video data. Neighbours stop at
          // metadata so the poster paints instantly without downloading the clip.
          preload={isActive ? 'auto' : 'metadata'}
          playsInline
          muted={muted}
          loop={false}
          poster={posterUrl ?? undefined}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onCanPlay={() => setReady(true)}
          onError={() => setFailed(true)}
          onClick={togglePlay}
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

      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-white/80">
            Não foi possível reproduzir este vídeo.
          </p>
        </div>
      )}

      {/* Buffering indicator, only while the active card genuinely has nothing to show. */}
      {isActive && !ready && !failed && videoUrl && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/30 border-t-white/90" />
        </div>
      )}

      {/* Tap-to-play affordance. Also the recovery path when autoplay was refused. */}
      {isActive && paused && (
        <button
          type="button"
          onClick={togglePlay}
          className="absolute inset-0 flex items-center justify-center bg-black/25"
          aria-label="Reproduzir"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/55">
            <Play size={28} className="translate-x-0.5 text-white" fill="currentColor" />
          </span>
        </button>
      )}

      {isActive && (
        <button
          type="button"
          onClick={onToggleMuted}
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white transition-colors hover:bg-black/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          aria-label={muted ? 'Ativar som' : 'Desativar som'}
          aria-pressed={!muted}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      )}
    </div>
  );
}

export default ShortPlayer;
