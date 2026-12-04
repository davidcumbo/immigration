import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, VolumeX } from 'lucide-react';
import { SHORTS_PLAYBACK, shortFitMediaClass, shortFitMode } from '../../lib/shortsConfig';
import { ShortMediaReflectWash } from './ShortMediaReflect';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortEngagementEvent, ShortMediaFailure, ShortPlaybackErrorReason, ShortPlaybackToken } from '../../lib/shortsClient';
import { classifyShortMediaFailure, recordShortEngagement, recordShortEngagementOnExit, shortMediaUrl } from '../../lib/shortsClient';
import {
  SHORT_PLAYBACK_RETRY_DELAYS_MS,
  SHORT_PLAYBACK_STALL_MS,
  acquireShortVideo,
  nextCardPreload,
  openingSecondBuffered,
  rateShortTtff,
  releaseShortVideo,
  setActiveShortVideo,
  startShortPlayback,
  unlockShortVideoSound,
} from '../../lib/shortsVideoPool';
import { currentRoute, reportPerformanceMetric } from '../../lib/performance/reportMetric';
import { cn } from '../../lib/utils';
import { mediaSrc } from '../../lib/platform';
import { dataSaverOn, subscribeDataUsage } from '../../lib/dataUsage';

/**
 * A clip that is not a Short: a sponsored Short (HIMMIH Ads, placement SHORTS). Public and
 * same-origin, so it needs no token — and it records NO Shorts engagement: a paid clip must never
 * teach the ranking anything, and its own events go through the ads engine (ShortAdSlide).
 */
export interface ShortPlayerClip {
  url: string;
  poster: string;
  width: number | null;
  height: number | null;
  label: string;
}

type ShortPlayerMedia =
  | { short: ShortFeedItem; token: ShortPlaybackToken | undefined; clip?: undefined }
  | { clip: ShortPlayerClip; short?: undefined; token?: undefined };

type ShortPlayerProps = ShortPlayerMedia & {
  /** The mint request for this short failed — retryable, and offered with a button. */
  tokenFailed?: boolean;
  /** The server looked at this specific short and declined to mint: it will not recover. */
  tokenRefused?: boolean;
  /**
   * The feed gave up re-minting on its own (the watchdog below asked twice, or the server
   * could not decide three times): same overlay and button as `tokenFailed`.
   */
  tokenStalled?: boolean;
  /** The server could not decide about this short yet and the feed is asking again. */
  tokenUndecided?: boolean;
  onRetryToken?: () => void;
  onPlaybackError?: (shortId: string) => void;
  /**
   * The active card has had neither a token nor a verdict for `tokenStallMs`. Called once
   * per period while that lasts: the feed answers the first call with one re-mint and the
   * second by declaring the card stalled.
   */
  onTokenStall?: (shortId: string) => void;
  /** Exactly one card in the feed is active; everything else is paused and silent. */
  isActive: boolean;
  /** Near the viewport: the poster is shown, and the card may be given a <video>. */
  isNear: boolean;
  /**
   * The card the viewer is about to reach. It is the ONLY inactive card allowed to hold a
   * <video> and touch the network — see `nextCardPreload` for how much it may fetch.
   */
  isNext?: boolean;
  /** The feed-wide sound choice. The toggle button lives in ShortCard's action rail. */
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
  /**
   * The clip is (true) or stopped being (false) actually played: frames moving, not a poster, a
   * spinner or a refusal. A sponsored Short measures itself by this — it is only "viewed" while
   * its video really plays (ShortAdSlide).
   */
  onPlayingChange?: (playing: boolean) => void;
};

/**
 * One Short. Owns its playback lifecycle, its recovery from failure and its telemetry.
 *
 * The things here that are load-bearing:
 *
 *  1. THE POSTER IS ITS OWN LAYER. It is an <img> under the video, painted the moment the
 *     card is near, and the video fades in over it once it actually has a frame. A swipe
 *     therefore never lands on black: the worst case is a still image for the instant it
 *     takes the first frame to decode. There is no processing ring on that wait.
 *  2. THE <video> IS POOLED, NOT RENDERED (src/lib/shortsVideoPool.ts). Only the active card
 *     and the one after it hold an element; it is attached here by hand and handed back
 *     when the card moves away, which both aborts its download and keeps the sound
 *     permission iOS grants per element alive from one card to the next.
 *  3. PLAYBACK NEVER DEAD-ENDS. A refusal to autoplay with sound becomes muted playback
 *     with a hint; an error or a stall is retried on its own, from where the clip was; and
 *     when retries run out the card offers a button rather than a sentence with no way out.
 *
 * Telemetry is buffered and flushed on an interval, so watching a video costs at most one
 * request every few seconds — never one per second, and never one per frame.
 */

/**
 * How many `playback_error` events this session may still send, across every card. The
 * events exist so that a failure is SEEN somewhere; a flapping connection sending one per
 * tick would just be a second failure.
 */
let playbackErrorBudget = SHORTS_PLAYBACK.maxPlaybackErrorsPerSession;

/**
 * The (Short, reason) pairs this session has already reported. At module scope, like the
 * budget: a card is torn down as soon as it leaves the viewer's neighbourhood and built again
 * on the way back, and a Short that fails the same way twice is still one fact.
 */
const reportedPlaybackErrors = new Set<string>();

/** Test-only: a fresh session's budget, and nothing reported yet. */
export function resetPlaybackErrorBudgetForTests(): void {
  playbackErrorBudget = SHORTS_PLAYBACK.maxPlaybackErrorsPerSession;
  reportedPlaybackErrors.clear();
}

export function ShortPlayer({
  short,
  token,
  clip,
  tokenFailed,
  tokenRefused,
  tokenStalled,
  tokenUndecided,
  onRetryToken,
  onPlaybackError,
  onTokenStall,
  isActive,
  isNear,
  isNext,
  muted,
  surface,
  onFirstMeaningfulView,
  pauseOverride = false,
  onPlaybackComplete,
  onPlayingChange,
}: ShortPlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // The viewer paused it, or the browser will not start it without a tap.
  const [paused, setPaused] = useState(false);
  // Sound is wanted but the browser refused it; the clip is playing muted meanwhile.
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [failed, setFailed] = useState(false);
  // The media itself answered 404 — the only failure that genuinely means "gone", as
  // opposed to an authorization that aged out.
  const [missing, setMissing] = useState(false);

  // Connection type is read once (`connection` is absent on Safari and Firefox). Data saver
  // can change while this card is on screen, so that one is state.
  const connectionHint = useRef(
    typeof navigator !== 'undefined'
      ? (navigator as { connection?: { saveData?: boolean; effectiveType?: string; downlink?: number } }).connection
      : undefined,
  ).current;
  const [saver, setSaver] = useState(dataSaverOn);
  useEffect(() => subscribeDataUsage(() => setSaver(dataSaverOn())), []);
  const nextPreload = nextCardPreload(connectionHint, saver);
  const saverRef = useRef(saver);
  saverRef.current = saver;

  // --- Telemetry buffer ----------------------------------------------------------------
  const bufferRef = useRef<ShortEngagementEvent[]>([]);
  const milestonesRef = useRef<Set<number>>(new Set());
  const countedViewRef = useRef(false);
  const impressionRef = useRef(false);
  const maxWatchMsRef = useRef(0);
  /** Wall clock when this card became the active player — for TTFF (no short id in the metric). */
  const activeStartedAtRef = useRef<number | null>(null);
  const ttffReportedRef = useRef(false);

  // The Short this player reports for — none for a sponsored clip, which reports nothing here.
  const shortId = short?.id ?? null;

  const flush = useCallback(() => {
    if (bufferRef.current.length === 0 || !shortId) return;
    const events = bufferRef.current.splice(0, bufferRef.current.length);
    void recordShortEngagement(shortId, events, surface);
  }, [shortId, surface]);

  /** The same, for a page that is being hidden or closed: a request that outlives the page. */
  const flushOnExit = useCallback(() => {
    if (bufferRef.current.length === 0 || !shortId) return;
    const events = bufferRef.current.splice(0, bufferRef.current.length);
    recordShortEngagementOnExit(shortId, events, surface);
  }, [shortId, surface]);

  const push = useCallback((event: ShortEngagementEvent) => {
    if (!shortId) return;
    bufferRef.current.push(event);
    if (bufferRef.current.length >= SHORTS_PLAYBACK.maxBufferedEvents) flush();
  }, [flush, shortId]);

  // Why this card could not play, for whoever is watching the telemetry (nobody could see a
  // black card before this). Once per (Short, reason) per session, and bounded per session;
  // it joins the card's own batch and never forces a flush — an error must not cost a
  // request of its own.
  const reportPlaybackError = useCallback((reason: ShortPlaybackErrorReason) => {
    if (!shortId || playbackErrorBudget <= 0) return;
    const pair = `${shortId}:${reason}`;
    if (reportedPlaybackErrors.has(pair)) return;
    reportedPlaybackErrors.add(pair);
    playbackErrorBudget -= 1;
    bufferRef.current.push({ type: 'playback_error', reason });
  }, [shortId]);

  // One write per Short watched: what a Short produces while it plays is sent when the
  // viewer moves on (this card stops being active), when the page is hidden — backgrounded
  // or closed, the last moment a request can still leave, so it leaves with `keepalive` —
  // and otherwise only every `flushIntervalMs` for a long clip. shorts_record_engagement
  // treats a batch as a whole (it locks the viewer's row once and writes the Short's counters
  // once), so fewer, fuller batches are strictly cheaper than one every few seconds.
  //
  // Only the ACTIVE card listens: every other card already sent its batch when it stopped
  // being active, so the active one is the only card that can hold anything unsent.
  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(flush, SHORTS_PLAYBACK.flushIntervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushOnExit();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushOnExit);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushOnExit);
      flush();
    };
  }, [isActive, flush, flushOnExit]);

  // An impression is the card actually being put in front of the viewer. It used to fire
  // for any card merely MOUNTED next to the active one — so the neighbour of every Short
  // watched was recorded as "shown" without ever being on screen, which the ranking then
  // read as "shown and skipped" and demoted for that viewer before they had seen it.
  useEffect(() => {
    if (!isActive || impressionRef.current) return;
    impressionRef.current = true;
    push({ type: 'impression' });
  }, [isActive, push]);

  const videoUrl = clip ? clip.url : short ? shortMediaUrl(short.id, short.master_manifest_path ?? short.video_path, token) : null;
  const posterUrl = clip ? clip.poster : short ? shortMediaUrl(short.id, short.poster_path, token) : null;
  const fit = shortFitMode(clip ? clip.width : short?.width ?? null, clip ? clip.height : short?.height ?? null);
  const label = clip ? clip.label : short?.caption || `Short de ${short?.page_name ?? 'uma página'}`;
  const fitClass = shortFitMediaClass(fit);

  // Only the playing card and the one after it hold an element. The card behind keeps its
  // poster and nothing else: swiping back is rare, and an element there would be a third
  // decoder and a third download for it.
  const wantsVideo = isNear && (isActive || (Boolean(isNext) && nextPreload !== 'none')) && Boolean(videoUrl) && !failed;

  // The newest URL, for the element to pick up when it (re)loads. A renewed token changes
  // the URL every half hour; an element that is playing fine is deliberately NOT given the
  // new one, because assigning `src` restarts the clip from zero.
  const urlRef = useRef(videoUrl);
  urlRef.current = videoUrl;

  // A fresh URL clears a previous failure — otherwise "could not play" would survive a
  // token that now actually works.
  useEffect(() => {
    setFailed(false);
    setMissing(false);
  }, [videoUrl]);

  // --- Recovery state ------------------------------------------------------------------
  const attemptsRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  /** One recovery at a time: an error and the stall watchdog can both fire for one failure. */
  const recoveringRef = useRef(false);
  /** Where the clip was when it broke, so a reload resumes instead of starting over. */
  const resumeAtRef = useRef(0);
  const lastProgressRef = useRef(0);
  /** The viewer's own pause, which no automatic path may undo. */
  const userPausedRef = useRef(false);

  // Latest values for the element's event listeners, which are attached once per element
  // and must not be torn down every time a prop changes mid-playback.
  const live = useRef({ isActive, muted, pauseOverride });
  live.current = { isActive, muted, pauseOverride };

  const beginPlayback = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    const outcome = await startShortPlayback(video, !live.current.muted);
    // The card may have been swiped away while that promise was pending.
    if (videoRef.current !== video || !live.current.isActive) return;
    if (outcome === 'playing') {
      setPaused(false);
      setSoundBlocked(false);
    } else if (outcome === 'playing-muted') {
      setPaused(false);
      setSoundBlocked(true);
    } else if (outcome === 'blocked') {
      setPaused(true);
      reportPlaybackError('autoplay_blocked');
    }
    // 'interrupted' changes nothing: a newer call or the error path owns the state.
  }, [reportPlaybackError]);

  const reload = useCallback(() => {
    const video = videoRef.current;
    const url = urlRef.current;
    if (!video || !url) return;
    video.src = url;
    video.load();
    lastProgressRef.current = Date.now();
    if (live.current.isActive && !live.current.pauseOverride && !userPausedRef.current && !saverRef.current) {
      void beginPlayback();
    }
  }, [beginPlayback]);

  /** The MediaError code of the last `error` event, so a decode failure is reported as one. */
  const lastMediaErrorCodeRef = useRef<number | null>(null);
  /** The ceiling on the recovery probe in flight, cleared with the element it was for. */
  const probeCeilingRef = useRef<number | null>(null);
  /**
   * Bumped whenever this card is given an element or hands one back. A recovery belongs to
   * the element it started on: its probe can answer long after that element went back to the
   * pool (a dead socket takes minutes to fail), and by then the lock has been released and the
   * card may be playing — or recovering — through another one.
   */
  const elementGenerationRef = useRef(0);

  /**
   * The clip errored or stopped making progress. Works out why, then retries on its own
   * with a growing delay; only when that is exhausted does the card show a message — and
   * the message comes with a button.
   *
   * An expired token (403) is recoverable and must never be reported as a missing video:
   * the feed is asked for a fresh one, and the reload below picks up whichever URL is
   * current by then. A 404 is the only case where the media genuinely is not there.
   *
   * One recovery at a time, but never for longer than `recoveryProbeCeilingMs`: the probe
   * is a fetch on a network that has just failed, which is exactly when a fetch is most
   * likely to hang — and while it hung, this lock silently swallowed every further error
   * and every watchdog tick, so the card never got its retries, its message or its button.
   */
  const recover = useCallback((cause: 'error' | 'stall' = 'error') => {
    const video = videoRef.current;
    const url = urlRef.current;
    if (recoveringRef.current) return;
    if (!url) {
      setFailed(true);
      return;
    }
    recoveringRef.current = true;
    if (video && live.current.isActive && video.currentTime > 0) {
      resumeAtRef.current = video.currentTime;
    }
    if (cause === 'stall') reportPlaybackError('stalled');
    const attempt = attemptsRef.current++;
    const errorCode = lastMediaErrorCodeRef.current;
    lastMediaErrorCodeRef.current = null;
    const generation = elementGenerationRef.current;
    let settled = false;
    let ceiling: number | null = null;
    const proceed = (reason: ShortMediaFailure) => {
      if (settled) return;
      settled = true;
      if (ceiling !== null) window.clearTimeout(ceiling);
      if (probeCeilingRef.current === ceiling) probeCeilingRef.current = null;
      // The element this recovery was for has been handed back, and its lock with it. Acting
      // now would restart the clip the viewer is watching on the element that replaced it, or
      // condemn that card on the old element's evidence — and clearing the ceiling through the
      // ref, as this once did, cancelled the current recovery's own ceiling.
      if (elementGenerationRef.current !== generation) return;
      // A decode error on bytes that are reachable is the decoder's fault, not the network's.
      const decode = reason === 'transient' && cause === 'error' && (errorCode === 3 || errorCode === 4);
      reportPlaybackError(decode ? 'decode' : reason);
      if (reason === 'missing') {
        recoveringRef.current = false;
        setMissing(true);
        setFailed(true);
        return;
      }
      if (reason === 'expired' && shortId) onPlaybackError?.(shortId);
      if (attempt >= SHORT_PLAYBACK_RETRY_DELAYS_MS.length) {
        recoveringRef.current = false;
        setFailed(true);
        return;
      }
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        recoveringRef.current = false;
        reload();
      }, SHORT_PLAYBACK_RETRY_DELAYS_MS[attempt]);
    };
    ceiling = window.setTimeout(() => proceed('transient'), SHORTS_PLAYBACK.recoveryProbeCeilingMs);
    probeCeilingRef.current = ceiling;
    void classifyShortMediaFailure(url).then(proceed, () => proceed('transient'));
  }, [onPlaybackError, reload, reportPlaybackError, shortId]);

  const retryNow = useCallback(() => {
    attemptsRef.current = 0;
    userPausedRef.current = false;
    setMissing(false);
    setFailed(false);
    // Clears the feed's "already refreshed this one" memory too, so a token that aged out
    // twice on the same card can still be renewed.
    onRetryToken?.();
  }, [onRetryToken]);

  // A connection that came back is the best possible moment to try again unprompted.
  useEffect(() => {
    if (!failed || missing || !isActive) return;
    const onOnline = () => retryNow();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [failed, missing, isActive, retryNow]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !live.current.isActive) return;
    lastProgressRef.current = Date.now();
    const watchMs = Math.round(video.currentTime * 1000);
    if (watchMs > maxWatchMsRef.current) maxWatchMsRef.current = watchMs;

    if (!countedViewRef.current && watchMs >= SHORTS_PLAYBACK.meaningfulViewMs) {
      countedViewRef.current = true;
      push({ type: 'view', watch_ms: watchMs });
      if (shortId) onFirstMeaningfulView?.(shortId);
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
  }, [push, shortId, onFirstMeaningfulView]);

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
    if (!saverRef.current) void beginPlayback();
    else setPaused(true);
  }, [push, onPlaybackComplete, beginPlayback]);

  // The listeners below are bound once per element; these refs are how they reach the
  // current callbacks without being re-bound.
  const handlers = useRef({ handleTimeUpdate, handleEnded, recover, onPlayingChange });
  handlers.current = { handleTimeUpdate, handleEnded, recover, onPlayingChange };

  // --- Element lifecycle ---------------------------------------------------------------
  useEffect(() => {
    const stage = stageRef.current;
    if (!wantsVideo || !stage) return;

    const video = acquireShortVideo();
    videoRef.current = video;
    elementGenerationRef.current += 1;
    video.className = cn(fitClass, 'transition-opacity duration-200');
    video.style.opacity = '0';
    video.setAttribute('aria-label', label);
    video.muted = true;
    video.preload = 'none';

    const onLoadedMetadata = () => {
      // Resuming after a recovery: go back to where the clip broke, not to the start.
      if (resumeAtRef.current > 0 && Number.isFinite(video.duration) && resumeAtRef.current < video.duration) {
        video.currentTime = resumeAtRef.current;
      }
      resumeAtRef.current = 0;
    };
    const onFrame = () => {
      video.style.opacity = '1';
    };
    const onPlaying = () => {
      onFrame();
      attemptsRef.current = 0;
      lastProgressRef.current = Date.now();
      if (!ttffReportedRef.current && activeStartedAtRef.current !== null) {
        const ms = Date.now() - activeStartedAtRef.current;
        ttffReportedRef.current = true;
        reportPerformanceMetric({
          name: 'shorts-ttff',
          value: ms,
          rating: rateShortTtff(ms),
          route: currentRoute(),
        });
      }
      handlers.current.onPlayingChange?.(true);
    };
    const onWaiting = () => {
      handlers.current.onPlayingChange?.(false);
    };
    const onPause = () => handlers.current.onPlayingChange?.(false);
    // Bytes arriving count as progress. Without this a clip that is merely SLOW to buffer
    // would be mistaken for a stalled one and reloaded — throwing away what it had fetched
    // and guaranteeing a slow connection never gets to play it.
    const onProgress = () => { lastProgressRef.current = Date.now(); };
    const onTimeUpdate = () => handlers.current.handleTimeUpdate();
    const onEnded = () => {
      handlers.current.onPlayingChange?.(false);
      handlers.current.handleEnded();
    };
    // `src` is set on the element itself, never through a <source> child: a failed
    // <source> reports its error on the <source>, which does not bubble, so the player
    // used to sit on a spinner for ever on exactly the failures it most needed to see.
    const onError = () => {
      handlers.current.onPlayingChange?.(false);
      lastMediaErrorCodeRef.current = typeof video.error?.code === 'number' ? video.error.code : null;
      handlers.current.recover('error');
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('loadeddata', onFrame);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('pause', onPause);
    video.addEventListener('progress', onProgress);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);

    stage.appendChild(video);
    video.src = urlRef.current ?? '';

    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('loadeddata', onFrame);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('progress', onProgress);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (probeCeilingRef.current !== null) {
        window.clearTimeout(probeCeilingRef.current);
        probeCeilingRef.current = null;
      }
      recoveringRef.current = false;
      videoRef.current = null;
      elementGenerationRef.current += 1;
      // Its listeners are gone before the pool pauses it: say so here instead.
      handlers.current.onPlayingChange?.(false);
      releaseShortVideo(video);
    };
    // `fitClass` and the label are fixed for a given short; the element is rebuilt only
    // when the card starts or stops needing one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsVideo]);

  // --- Playback lifecycle --------------------------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!isActive) {
      // Waiting in line. It does not play and it makes no sound. `auto` fetches the opening
      // seconds; on 2G/3G that fetch stops once the first second is buffered.
      video.preload = nextPreload === 'none' ? 'none' : 'auto';
      video.pause();
      video.muted = true;
      if (nextPreload !== 'none' && video.readyState === 0 && video.networkState === HTMLMediaElement.NETWORK_EMPTY) {
        video.load();
      }
      const stopAtOpeningSecond = () => {
        if (nextPreload !== 'opening') return;
        if (openingSecondBuffered(video.buffered, video.duration)) video.preload = 'none';
      };
      if (nextPreload === 'opening') video.addEventListener('progress', stopAtOpeningSecond);
      if (video.currentTime > 0) video.currentTime = 0;
      userPausedRef.current = false;
      setPaused(false);
      setSoundBlocked(false);
      activeStartedAtRef.current = null;
      ttffReportedRef.current = false;
      return () => {
        if (nextPreload === 'opening') video.removeEventListener('progress', stopAtOpeningSecond);
      };
    }

    setActiveShortVideo(video);
    video.preload = 'auto';
    activeStartedAtRef.current = Date.now();
    ttffReportedRef.current = false;

    if (pauseOverride) {
      // TEMPORARY (an overlay is open over this exact short): pause in place, keep the
      // position, and resume from it when the overlay closes.
      video.pause();
      return () => setActiveShortVideo(null);
    }

    lastProgressRef.current = Date.now();
    if (!userPausedRef.current && !saver) void beginPlayback();
    else if (saver) {
      video.pause();
      setPaused(true);
    }
    return () => setActiveShortVideo(null);
  }, [isActive, pauseOverride, wantsVideo, muted, nextPreload, saver, beginPlayback]);

  // A clip that should be playing and has not moved is treated like an error. This is what
  // catches the failures that raise no event at all: a connection that went quiet mid-
  // download, or a request the network never answered.
  useEffect(() => {
    if (!isActive || pauseOverride || paused || failed || !wantsVideo) return;
    let lastTime = -1;
    const id = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || document.hidden) {
        lastProgressRef.current = Date.now();
        return;
      }
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastProgressRef.current = Date.now();
        return;
      }
      if (video.ended || (video.paused && userPausedRef.current)) return;
      if (Date.now() - lastProgressRef.current > SHORT_PLAYBACK_STALL_MS) {
        lastProgressRef.current = Date.now();
        handlers.current.recover('stall');
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [isActive, pauseOverride, paused, failed, wantsVideo]);

  // The other kind of stuck: an ACTIVE card with no video URL and no verdict — no token yet,
  // or a token the feed is still waiting for. Nothing above can see it (every watchdog
  // needs an element), and it is the state every black card the owner reported was in. The
  // feed is told every `tokenStallMs`: once for a re-mint, the second time to give up and
  // show the button. Paused while the page is hidden, where nothing is expected to load.
  const onTokenStallRef = useRef(onTokenStall);
  onTokenStallRef.current = onTokenStall;
  const tokenProblem = !videoUrl && (Boolean(tokenRefused) || Boolean(tokenFailed) || Boolean(tokenStalled));
  const tokenStarved = isActive && Boolean(short) && !clip && !videoUrl && !tokenProblem;
  useEffect(() => {
    if (!tokenStarved || !shortId) return;
    let timer: number | null = null;
    const disarm = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    };
    const arm = () => {
      disarm();
      timer = window.setTimeout(() => {
        reportPlaybackError('no_token');
        onTokenStallRef.current?.(shortId);
        arm();
      }, SHORTS_PLAYBACK.tokenStallMs);
    };
    const onVisibility = () => {
      if (document.hidden) disarm();
      else if (timer === null) arm();
    };
    if (!document.hidden) arm();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disarm();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tokenStarved, shortId, reportPlaybackError]);

  // The feed's verdicts on the active card are failures worth seeing too.
  useEffect(() => {
    if (!isActive || videoUrl) return;
    if (tokenRefused) reportPlaybackError('refused');
    else if (tokenStalled) reportPlaybackError('stalled');
    else if (tokenFailed) reportPlaybackError('no_token');
    else if (tokenUndecided) reportPlaybackError('undecided');
  }, [isActive, videoUrl, tokenRefused, tokenStalled, tokenFailed, tokenUndecided, reportPlaybackError]);

  // Leaving the tab (or backgrounding the app) must stop audio and stop burning data.
  useEffect(() => {
    const onVisibility = () => {
      const video = videoRef.current;
      if (!video) return;
      if (document.hidden) {
        video.pause();
        flush();
      } else if (live.current.isActive && !live.current.pauseOverride && !userPausedRef.current && !saverRef.current) {
        lastProgressRef.current = Date.now();
        void beginPlayback();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [flush, beginPlayback]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedRef.current = false;
      // This IS a tap, so it is also the moment the pool can be activated — for this card
      // and, through the pool, for the ones after it. Every play tap, not only the unmuted
      // one: iOS Low Power Mode refuses each fresh element until a tap has touched it, and
      // a muted feed used to need one tap per Short for the whole session.
      unlockShortVideoSound({ muted: live.current.muted });
      void beginPlayback();
    } else {
      userPausedRef.current = true;
      video.pause();
      setPaused(true);
    }
  }, [beginPlayback]);

  const enableSound = useCallback(() => {
    unlockShortVideoSound();
    setSoundBlocked(false);
  }, []);

  // Flush whatever is buffered when this card unmounts, so a fast scroll away does not
  // silently drop the watch data it just produced.
  useEffect(() => () => flush(), [flush]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {/* Full-bleed sharp poster under the pooled <video>. Wash only when a surface still
          asks for contain; cover playback paints the poster edge-to-edge. */}
      {isNear && posterUrl ? (
        <>
          {fit === 'contain' ? <ShortMediaReflectWash src={posterUrl} /> : null}
          <img
            src={mediaSrc(posterUrl)}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            className={cn(fitClass, 'relative z-[1]')}
          />
        </>
      ) : null}
      <div ref={stageRef} className="absolute inset-0 z-[2]" />

      {/*
        Every non-playing state that leaves the card showing nothing but a poster gets an
        explicit reason here, rather than the silent black rectangle this used to leave
        behind. Gated on `!videoUrl`: a verdict is about the token, and a card holding a
        token that works (a late answer, a token handed over by a grid) must play rather
        than wear an error message. Only two of these are final — a short the server will
        not authorize, and media that is gone; every other one offers a way to try again.
        A stalled card (the feed gave up re-minting on its own) wears the same overlay and
        button as a failed mint: the viewer's next move is the same.
      */}
      {!videoUrl && tokenRefused ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-error">
            Este Short já não está disponível.
          </p>
        </div>
      ) : !videoUrl && (tokenFailed || tokenStalled) ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-error">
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
          <p className="text-sm font-semibold text-error">
            Este vídeo já não está disponível.
          </p>
        </div>
      ) : failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 px-8 text-center">
          <p className="text-sm font-semibold text-error">
            Não foi possível reproduzir este vídeo.
          </p>
          <button
            type="button"
            onClick={retryNow}
            className="rounded-full border border-white/40 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {/* Pausing is the CENTRE of the frame only — the patch of screen the play button
          itself occupies — not the whole video. Tapping anywhere else (to read the
          caption, to reach for a control, or just resting a thumb while watching) no
          longer stops playback, which is the behaviour this surface is modelled on.
          Rendered whether or not it is paused, so the same target both pauses and
          resumes; only the dimming and the glyph appear once it is actually paused. */}
      {isActive && !failed && !tokenProblem && (
        <button
          type="button"
          onClick={togglePlay}
          // The centre is the video too: two quick taps here like the Short (ShortCard).
          data-double-tap
          aria-label={paused ? 'Reproduzir' : 'Pausar'}
          className="absolute left-1/2 top-1/2 flex h-24 w-24 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {paused && (
            <span className="ui-liquid ui-liquid--dark flex h-16 w-16 items-center justify-center rounded-full">
              <Play size={28} className="translate-x-0.5 text-white" fill="currentColor" />
            </span>
          )}
        </button>
      )}

      {/* The browser would not start this clip with sound, so it is playing muted. One tap
          here turns the sound on for this Short and for the rest of the session. */}
      {isActive && soundBlocked && !muted && !paused && !failed && (
        <button
          type="button"
          onClick={enableSound}
          className="ui-liquid ui-liquid--dark absolute left-1/2 top-[calc(env(safe-area-inset-top)+4rem)] z-20 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 fs-13 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <VolumeX size={16} strokeWidth={2.6} />
          Toca para ativar o som
        </button>
      )}
    </div>
  );
}

export default ShortPlayer;
