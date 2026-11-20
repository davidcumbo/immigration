import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  LANDING_AIAAN_VIEWS, type LandingAirportView, type LandingSky,
} from './landingSky';
import { useBusinessT } from './i18n';

const VIEWS: LandingAirportView[] = ['exterior', 'aerial', 'airside'];

type Props = {
  sky: LandingSky;
};

/**
 * Lightweight cinematic orbit of AIAAN (Luanda): drag to look around compressed
 * WebP plates (~45–100KB). Day/night follows local sky; inactive views stay unloaded.
 */
export function LandingOrbitScene({ sky }: Props) {
  const { t } = useBusinessT();
  const rootRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<LandingAirportView>('exterior');
  const [yaw, setYaw] = useState(0.42);
  const [pitch, setPitch] = useState(0.48);
  const dragRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    yaw: number;
    pitch: number;
  } | null>(null);

  const daySrc = LANDING_AIAAN_VIEWS[view].day;
  const nightSrc = LANDING_AIAAN_VIEWS[view].night;

  useEffect(() => {
    const warm = new Image();
    warm.decoding = 'async';
    warm.src = sky === 'day' ? nightSrc : daySrc;
  }, [sky, daySrc, nightSrc]);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    rootRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, yaw, pitch };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const w = rootRef.current?.clientWidth || 1;
    const h = rootRef.current?.clientHeight || 1;
    setYaw(clamp01(drag.yaw - dx / (w * 1.35)));
    setPitch(clamp01(drag.pitch + dy / (h * 2.4)));
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  }

  return (
    <div
      ref={rootRef}
      className={`biz-landing-orbit is-${sky}`}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <OrbitPlate src={daySrc} shown={sky === 'day'} yaw={yaw} pitch={pitch} priority={sky === 'day'} />
      <OrbitPlate src={nightSrc} shown={sky === 'night'} yaw={yaw} pitch={pitch} priority={sky === 'night'} />
      <div className="biz-landing-scene-veil" />
      <div className="biz-landing-orbit-hint">
        <span>{t('landing.orbit.drag')}</span>
      </div>
      <div
        className="biz-landing-orbit-views"
        role="group"
        aria-label={t('landing.orbit.viewsLabel')}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            className={`biz-landing-orbit-view${view === v ? ' is-active' : ''}`}
            aria-pressed={view === v}
            onClick={() => {
              setView(v);
              setYaw(0.42);
              setPitch(0.48);
            }}
          >
            {t(`landing.orbit.view.${v}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

function OrbitPlate({
  src,
  shown,
  yaw,
  pitch,
  priority,
}: {
  src: string;
  shown: boolean;
  yaw: number;
  pitch: number;
  priority: boolean;
}) {
  return (
    <div
      className={`biz-landing-orbit-plate${shown ? ' is-shown' : ''}`}
      style={{
        backgroundImage: `url(${src})`,
        backgroundPosition: `${yaw * 100}% ${pitch * 100}%`,
      }}
    >
      <img
        src={src}
        alt=""
        width={1536}
        height={864}
        decoding="async"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'low'}
        className="biz-landing-orbit-decode"
      />
    </div>
  );
}

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}
