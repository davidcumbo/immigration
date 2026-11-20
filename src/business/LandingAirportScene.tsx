import { useEffect, useRef, useState } from 'react';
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
 * Opening title: airport name descends from the sky + “Africa Source of Life”.
 * Day/night follows the viewer local clock via CSS grade + poster swap.
 */
export function LandingAirportScene({ sky }: Props) {
  const { t } = useBusinessT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const poster = sky === 'day' ? LANDING_NDJILI_POSTER : LANDING_NDJILI_NIGHT_POSTER;
  const [introPhase, setIntroPhase] = useState<'play' | 'done'>('play');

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

  useEffect(() => {
    if (introPhase !== 'play') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ms = reduced ? 2200 : 7800;
    const id = window.setTimeout(() => setIntroPhase('done'), ms);
    return () => window.clearTimeout(id);
  }, [introPhase]);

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
        preload="auto"
      />
      <div className="biz-landing-scene-veil" />

      {introPhase === 'play' ? (
        <div className="biz-landing-cinema" data-motion="sky-title">
          <div className="biz-landing-cinema-sky" />
          <div className="biz-landing-cinema-stack">
            <p className="biz-landing-cinema-place">{t('landing.airport.place')}</p>
            <h2 className="biz-landing-cinema-title">{t('landing.airport.title')}</h2>
            <div className="biz-landing-cinema-rule" />
            <p className="biz-landing-cinema-tagline">{t('landing.airport.tagline')}</p>
          </div>
        </div>
      ) : null}

      <div className={`biz-landing-orbit-hint${introPhase === 'play' ? ' is-intro' : ''}`}>
        <span>{t('landing.airport.credit')}</span>
      </div>
    </div>
  );
}
