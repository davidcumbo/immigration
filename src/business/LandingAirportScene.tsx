import { useEffect, useRef } from 'react';
import {
  LANDING_NDJILI_NIGHT_POSTER, LANDING_NDJILI_POSTER, LANDING_NDJILI_VIDEO, type LandingSky,
} from './landingSky';
import { useBusinessT } from './i18n';

type Props = {
  sky: LandingSky;
};

/**
 * N'djili (FIH, Kinshasa) — short highlight loop cut from the source film
 * https://www.youtube.com/watch?v=zieIUWGWkMQ (~16s, muted, self-hosted WebM).
 * Day/night follows the viewer local clock via CSS grade + poster swap.
 */
export function LandingAirportScene({ sky }: Props) {
  const { t } = useBusinessT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const poster = sky === 'day' ? LANDING_NDJILI_POSTER : LANDING_NDJILI_NIGHT_POSTER;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    const play = () => { void el.play().catch(() => {}); };
    play();
    const onVis = () => {
      if (document.visibilityState === 'visible') play();
      else el.pause();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  return (
    <div className={`biz-landing-orbit biz-landing-video is-${sky}`} aria-hidden="true">
      <img className="biz-landing-video-poster" src={poster} alt="" width={1280} height={720} decoding="async" fetchPriority="high" />
      <video
        ref={videoRef}
        className="biz-landing-video-el"
        src={LANDING_NDJILI_VIDEO}
        poster={poster}
        muted
        playsInline
        loop
        autoPlay
        preload="metadata"
      />
      <div className="biz-landing-scene-veil" />
      <div className="biz-landing-orbit-hint">
        <span>{t('landing.airport.credit')}</span>
      </div>
    </div>
  );
}
