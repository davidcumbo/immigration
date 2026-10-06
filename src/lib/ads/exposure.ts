/**
 * Measuring an ad on screen, to the IAB/MRC viewability standard every major network reports by.
 *
 *   IMPRESSION  the ad reached the screen (any of it, in a visible tab) — once per mount.
 *   VIEWABLE    at least 50% of it was on screen, in a visible tab, for one continuous second —
 *               two for a sponsored Short, which is a playing video (VIDEO_VIEWABLE_DWELL_MS) —
 *               once per mount. This is what a CPM campaign pays for, and what the daily caps count.
 *
 * Scrolling past in under a second, a background tab, or an ad below the fold never produces a
 * VIEWABLE. The second restarts from zero whenever the ad drops under half or the tab is hidden.
 */

import { useEffect, useRef } from 'react';
import { adEvents } from '../adEvents';
import { markSlotViewed } from './delivery';
import { recordAdExposure } from './readerState';
import { matchSignals } from './targeting';
import type { AdSlotChoice } from './types';

export const VIEWABLE_RATIO = 0.5;
export const VIEWABLE_DWELL_MS = 1000;
/**
 * The video standard: two continuous seconds of a video that is actually playing. For a sponsored
 * Short (ShortAdSlide), which passes `viewable` = its player really playing; a video that waits
 * for a tap is measured as the image its poster is.
 */
export const VIDEO_VIEWABLE_DWELL_MS = 2000;

export function useAdExposure<T extends Element>(
  choice: AdSlotChoice | null,
  viewerId: string | null,
  options: {
    dwellMs?: number;
    /**
     * May the ad count as seen right now, besides being on screen? False holds VIEWABLE (and
     * restarts its dwell) — a sponsored Short whose video is not playing, blocked or failed, is
     * not "viewed", however long its poster sits there. IMPRESSION is never held.
     */
    viewable?: boolean;
  } = {},
) {
  const ref = useRef<T | null>(null);
  const unitId = choice?.unit.id ?? null;
  const slotKey = choice?.slotKey ?? null;
  const dwellMs = options.dwellMs ?? VIEWABLE_DWELL_MS;
  const viewable = options.viewable ?? true;
  const viewableRef = useRef(viewable);
  viewableRef.current = viewable;
  // The running measurement's own check, so a change of `viewable` is acted on at once.
  const reevaluate = useRef<() => void>(() => {});
  useEffect(() => { reevaluate.current(); }, [viewable]);

  useEffect(() => {
    const element = ref.current;
    if (!element || !choice || !viewerId || typeof IntersectionObserver === 'undefined') return;

    const base = {
      viewerId,
      unitId: choice.unit.id,
      placement: choice.placement,
      preview: choice.preview,
      signals: matchSignals(choice.reasons),
    };
    let impressed = false;
    let viewed = false;
    let ratio = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tabVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

    const stopTimer = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };

    const evaluate = () => {
      if (!impressed && ratio > 0 && tabVisible()) {
        impressed = true;
        adEvents.track({ ...base, type: 'IMPRESSION' });
      }
      if (viewed) return;
      if (ratio >= VIEWABLE_RATIO && tabVisible() && viewableRef.current) {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          if (viewed || ratio < VIEWABLE_RATIO || !tabVisible() || !viewableRef.current) return;
          viewed = true;
          markSlotViewed(choice.slotKey);
          recordAdExposure(viewerId, choice.unit.adSetId, Date.now());
          adEvents.track({ ...base, type: 'VIEWABLE' });
          observer.disconnect();
          document.removeEventListener('visibilitychange', evaluate);
        }, dwellMs);
      } else {
        stopTimer();
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
        evaluate();
      },
      { threshold: [0, 0.25, VIEWABLE_RATIO, 0.75, 1] },
    );
    observer.observe(element);
    document.addEventListener('visibilitychange', evaluate);
    reevaluate.current = evaluate;

    return () => {
      reevaluate.current = () => {};
      observer.disconnect();
      document.removeEventListener('visibilitychange', evaluate);
      stopTimer();
    };
    // `choice` is identified by its unit and slot; a re-render with the same ones is the same ad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId, slotKey, viewerId, dwellMs]);

  return ref;
}

/**
 * VIDEO_COMPLETE: the reader played a video ad to its end. Playback is always theirs to start
 * (no autoplay outside Shorts), so this is real attention, reported with the placement it ran on.
 * Reporting only — never billed.
 */
export function trackAdVideoComplete(choice: AdSlotChoice, viewerId: string | null): void {
  if (!viewerId || choice.unit.format !== 'VIDEO') return;
  adEvents.track({
    viewerId,
    unitId: choice.unit.id,
    placement: choice.placement,
    preview: choice.preview,
    type: 'VIDEO_COMPLETE',
    signals: matchSignals(choice.reasons),
  });
}

/** CLICK: the reader opened the ad (its HIMMIH page). Reporting only — never billed. */
export function trackAdOpen(choice: AdSlotChoice, viewerId: string | null): void {
  if (!viewerId) return;
  adEvents.track({
    viewerId,
    unitId: choice.unit.id,
    placement: choice.placement,
    preview: choice.preview,
    type: 'CLICK',
    signals: matchSignals(choice.reasons),
  });
}
