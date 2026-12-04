import { useEffect, useRef, useState } from 'react';
import { mediaSrc } from '../platform';
import {
  LANDING_NDJILI_NIGHT_POSTER, LANDING_NDJILI_POSTER, LANDING_NDJILI_VIDEO, type LandingSky,
} from './sky';

/** Full cinematic title hold — hero UI must stay hidden until this ends. */
export const LANDING_CINEMA_MS = 9000;
export const LANDING_CINEMA_REDUCED_MS = 2400;

export type LandingAirportCopy = {
  place: string;
  title: string;
  tagline: string;
  credit: string;
};

type Props = {
  sky: LandingSky;
  copy: LandingAirportCopy;
  onIntroDone?: () => void;
};

/**
 * N'djili (FIH, Kinshasa) — short highlight loop for Business / Ads signed-out landings.
 * Opening: English airport name in the sky band; “Africa Source of Life” parts out of the clouds.
 */
export function LandingAirportScene({ sky, copy, onIntroDone }: Props) {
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
    <div className={`him-landing-orbit him-landing-video is-${sky}${introPhase === 'play' ? ' is-cinema' : ''}`} aria-hidden="true">
      <div className="him-landing-video-stage">
        <img className="him-landing-video-poster" src={mediaSrc(poster)} alt="" width={1280} height={720} decoding="async" fetchPriority="high" />
        <video
          ref={videoRef}
          className="him-landing-video-el"
          src={mediaSrc(LANDING_NDJILI_VIDEO)}
          poster={mediaSrc(poster)}
          muted
          playsInline
          loop
          autoPlay
          preload="auto"
        />
        <div className="him-landing-scene-veil" />

        {introPhase === 'play' ? (
          <div className="him-landing-cinema" data-motion="sky-clouds">
            <div className="him-landing-cinema-stack">
              <p className="him-landing-cinema-place">{copy.place}</p>
              <h2 className="him-landing-cinema-title">{copy.title}</h2>
              <div className="him-landing-cinema-rule" />
              <div className="him-landing-cinema-tagwrap">
                <p className="him-landing-cinema-tagline">{copy.tagline}</p>
                <span className="him-landing-cinema-cloud is-a" />
                <span className="him-landing-cinema-cloud is-b" />
                <span className="him-landing-cinema-cloud is-c" />
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className={`him-landing-orbit-hint${introPhase === 'play' ? ' is-intro' : ''}`}>
        <span>{copy.credit}</span>
      </div>
    </div>
  );
}
