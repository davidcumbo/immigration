import React, { useEffect, useId, useState } from 'react';
import { useActivationPlays } from '../../hooks/useActivationPlays';
import { VerifiedBadge } from '../VerifiedBadge';
import './approvedStamp.css';

/** How long the stamp stays: its animation's duration, and the timer that removes it. */
export const APPROVED_STAMP_MS = 2600;

/** The house whose stamp it is, its word, and who signs it (the owner, 2026-10-24) — always in
 * English ("mude o carimbo para inglês"), never translated. */
const STAMP_HOUSE = 'HIMMIH TRIP';
const STAMP_WORD = 'APPROVED!';
const STAMP_SIGNATURE = 'Panfilo Puabo Cumbo';

/**
 * A like stamps the post, Short or story (the owner, 2026-10-24: "ao gostar deve mostrar o carimbo
 * de visto, como se carimbasse no centro do post APROVADO!", "HIMMIH TRIP, assinado pelo Panfilo
 * Puabo Cumbo", "como um carimbo real com tinta real e bordas reais", "tintura ultra realista"):
 * a compact rubber stamp comes down on the middle of the media, holds, and fades. Only for the
 * viewer's own tap (useActivationPlays); a timer takes it away, so it leaves where motion is
 * reduced too. Its parent must be positioned; it never takes a tap. `replays` counts double taps
 * on something already liked: each one stamps again, as Instagram's heart does.
 *
 * The ink is an SVG filter on a still inner layer — rubber edges that wander a hair, a fine grain
 * where the ink did not take, and a light unevenness of pressure — so it is painted once and only
 * the outer layer moves. Kept subtle so the stamp reads sharp and professional (the owner,
 * 2026-10-24: "mais nítido e profissional, sem perder o estilo realista").
 */
export function ApprovedStamp({ active, replays = 0 }: { active: boolean; replays?: number }) {
  const plays = useActivationPlays(active) + replays;
  const [shown, setShown] = useState(0);
  const ink = `approved-stamp-ink-${useId().replace(/:/g, '')}`;
  useEffect(() => {
    if (!plays) return;
    setShown(plays);
    const timer = window.setTimeout(() => setShown(0), APPROVED_STAMP_MS);
    return () => window.clearTimeout(timer);
  }, [plays]);
  if (!shown || !active) return null;
  return (
    // data-guide-block: the first-visit guide waits while a stamp is on screen (src/guide/GuideHost.tsx).
    <span className="approved-stamp-layer" aria-hidden="true" data-guide-block="">
      <svg className="approved-stamp-defs" width="0" height="0" focusable="false">
        <filter id={ink} x="-8%" y="-8%" width="116%" height="116%">
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="3" result="warp" />
          <feDisplacementMap in="SourceGraphic" in2="warp" scale="1.1" xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="11" result="grain" />
          <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.3 1.62" result="grainMask" />
          <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="1" seed="5" result="blot" />
          <feColorMatrix in="blot" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.9 1.45" result="blotMask" />
          <feComposite in="rough" in2="grainMask" operator="in" result="grained" />
          <feComposite in="grained" in2="blotMask" operator="in" />
        </filter>
      </svg>
      <span key={shown} className="approved-stamp" style={{ animationDuration: `${APPROVED_STAMP_MS}ms` }}>
        <span className="approved-stamp-ink" style={{ filter: `url(#${ink})` }}>
          <span className="approved-stamp-house">{STAMP_HOUSE}</span>
          <span className="approved-stamp-word"><VerifiedBadge size="1.1em" />{STAMP_WORD}</span>
        </span>
        {/* Signed in pen over the stamp, so crisp — not in the stamp's worn ink. */}
        <span className="approved-stamp-signature">{STAMP_SIGNATURE}</span>
      </span>
    </span>
  );
}
