import { useEffect, useRef, useState } from 'react';
import {
  LANDING_NDJILI_NIGHT_POSTER, LANDING_NDJILI_POSTER, LANDING_NDJILI_VIDEO, type LandingSky,
} from './landingSky';
import { useBusinessT } from './i18n';

/** Full cinematic title hold — hero UI must stay hidden until this ends. */
export const LANDING_CINEMA_MS = 9000;
export const LANDING_CINEMA_REDUCED_MS = 2400;

type Props = {
  sky: LandingSky;
  onIntroDone?: () => void;
};

/**
 * N'djili (FIH, Kinshasa) — short highlight loop cut from the source film
 * https://www.youtube.com/watch?v=zieIUWGWkMQ (~16s, muted, self-hosted WebM).
 * Opening: airport name in the sky band; “Africa Source of Life” parts out of the clouds.
 * Day/night follows the viewer local clock via CSS grade + poster swap.
 */
export function LandingAirportScene({ sky, onIntroDone }: Props) {
  const { t } = useBusinessT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const onDoneRef = useRef(onIntroDone);
  onDoneRef.current = onIntroDone;
  const poster = sky === 'day' ? LANDING_NDJILI_POSTER : LANDING_NDJILI_NIGHT_POSTER;
  const [introPhase, setIntroPhase] = useState<'play' | 'done'>('play');
  const doneRef = useRef(false);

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
    const ms = reduced ? LANDING_CINEMA_REDUCED_MS : LANDING_CINEMA_MS;
    const id = window.setTimeout(() => {
      setIntroPhase('done');
      if (!doneRef.current) {
        doneRef.current = true;
        onDoneRef.current?.();
      }
    }, ms);
    return () => window.clearTimeout(id);
  }, [introPhase]);

  return (
    <div className={`biz-landing-orbit biz-landing-video is-${sky}${introPhase === 'play' ? ' is-cinema' : ''}`} aria-hidden="true">
      {/* Stage matches the letterboxed 16:9 film so titles sit in the real sky/clouds. */}
      <div className="biz-landing-video-stage">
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
          <div className="biz-landing-cinema" data-motion="sky-clouds">
            <div className="biz-landing-cinema-stack">
              <p className="biz-landing-cinema-place">{t('landing.airport.place')}</p>
              <h2 className="biz-landing-cinema-title">{t('landing.airport.title')}</h2>
              <div className="biz-landing-cinema-rule" />
              <div className="biz-landing-cinema-tagwrap">
                <p className="biz-landing-cinema-tagline">{t('landing.airport.tagline')}</p>
                <span className="biz-landing-cinema-cloud is-a" />
                <span className="biz-landing-cinema-cloud is-b" />
                <span className="biz-landing-cinema-cloud is-c" />
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className={`biz-landing-orbit-hint${introPhase === 'play' ? ' is-intro' : ''}`}>
        <span>{t('landing.airport.credit')}</span>
      </div>
    </div>
  );
}
