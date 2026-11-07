import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { TAIL, bubblePath, placeBubble, type Box, type GuideShape } from './shapes';

/**
 * One bubble of the guide: the shape from the owner's sheet, in the menu's glass, its tail on the
 * target. Drawn in two passes — the words are measured at their natural size first, then the shape is
 * cut around them — so it fits any language and any phone, down to 320 px wide: a one-line pill that
 * would not fit becomes a card and wraps.
 */

export interface GuideBubbleProps {
  text: string;
  /** "2 de 7", "Panfilo.ai", or nothing. */
  tag: string | null;
  laterLabel: string;
  shape: GuideShape;
  place: 'above' | 'below';
  target: Box;
  onLater: () => void;
}

/** Inline style with the bubble's own custom properties (where it grows from). */
type BubbleStyle = CSSProperties & { '--guide-origin-x'?: string; '--guide-origin-y'?: string; '--guide-from-y'?: string };

/** Room kept between a bubble and the screen's edges (plus the safe areas). */
const EDGE = 10;

/**
 * The part of the screen the member can see, in the viewport's own coordinates. On a phone the on-screen keyboard
 * covers the lower part WITHOUT changing window.innerHeight, so a bubble placed by that height went under the keys
 * (the owner, 2026-11-07: "a nuvem deve ficar na parte superior, pois o usuário não consegue ver o que diz, o teclado
 * tapa"). The visual viewport is what is really on show.
 */
export function visibleScreen(): { top: number; bottom: number } {
  const visual = typeof window !== 'undefined' ? window.visualViewport : null;
  return visual ? { top: visual.offsetTop, bottom: visual.offsetTop + visual.height } : { top: 0, bottom: window.innerHeight };
}

/** The phone's safe areas, as the browser resolves them (a custom property would hand back "env(…)"). */
function safeInsets(): { top: number; bottom: number; left: number; right: number } {
  let probe = document.getElementById('guide-safe-probe');
  if (!probe) {
    probe = document.createElement('div');
    probe.id = 'guide-safe-probe';
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;'
      + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(probe);
  }
  const css = getComputedStyle(probe);
  return {
    top: parseFloat(css.paddingTop) || 0,
    right: parseFloat(css.paddingRight) || 0,
    bottom: parseFloat(css.paddingBottom) || 0,
    left: parseFloat(css.paddingLeft) || 0,
  };
}

export function GuideBubble({ text, tag, laterLabel, shape, place, target, onLater }: GuideBubbleProps) {
  const id = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<GuideShape>(shape);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [entered, setEntered] = useState(false);
  // The keyboard opening or closing, and the page scrolling under it, change what is on show: place the bubble again.
  const [, setScreenTick] = useState(0);
  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return undefined;
    const again = () => setScreenTick((n) => n + 1);
    visual.addEventListener('resize', again);
    visual.addEventListener('scroll', again);
    return () => {
      visual.removeEventListener('resize', again);
      visual.removeEventListener('scroll', again);
    };
  }, []);

  // Measure the words as they lie, after every render (they change with the language and the
  // screen); a pill too wide for this screen becomes a card. The size comparison ends the loop.
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const w = Math.ceil(el.offsetWidth);
    const h = Math.ceil(el.offsetHeight);
    const insets = safeInsets();
    if (drawn === 'pill' && w > window.innerWidth - 2 * EDGE - insets.left - insets.right) {
      setDrawn('card');
      setSize(null);
      return;
    }
    if (!size || size.w !== w || size.h !== h) setSize({ w, h });
  });

  // In once it has a shape: the glass clears, the words fade in, the bubble settles from its tail.
  useEffect(() => {
    if (!size || entered) return;
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, [size, entered]);

  const tail = TAIL[drawn];
  let style: BubbleStyle = { left: 0, top: 0, visibility: 'hidden' };
  let path = '';
  let side: 'up' | 'down' = 'down';
  if (size) {
    const insets = safeInsets();
    const visible = visibleScreen();
    const p = placeBubble(drawn, size.w, size.h, target, {
      width: window.innerWidth,
      // The bottom edge of what is on show (the keyboard's top, when it is up), so its room below is the real one.
      height: visible.bottom,
      top: Math.max(insets.top, visible.top),
      bottom: visible.bottom >= window.innerHeight ? insets.bottom : 0,
      margin: EDGE + Math.max(insets.left, insets.right),
    }, place);
    side = p.side;
    path = bubblePath(drawn, size.w, size.h, p.tx, p.side);
    style = {
      left: p.left,
      top: p.top,
      width: size.w,
      height: size.h + tail,
      '--guide-origin-x': `${p.tx}px`,
      '--guide-origin-y': p.side === 'up' ? '0px' : `${size.h + tail}px`,
      '--guide-from-y': p.side === 'up' ? '-6px' : '6px',
    };
  }

  const maskId = `${id}-mask`;
  const edgeId = `${id}-edge`;
  const total = size ? size.h + tail : 0;

  return (
    <div
      className={`guide-bubble guide-bubble--${drawn}${entered ? ' is-in' : ''}`}
      style={style}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${id}-text`}
    >
      {size && <div className="guide-bubble-glass" style={{ clipPath: `path('${path}')`, WebkitClipPath: `path('${path}')` }} />}
      {size && (
        <svg className="guide-bubble-edge" width={size.w} height={total} viewBox={`0 0 ${size.w} ${total}`} aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id={edgeId} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" style={{ stopColor: 'var(--guide-spec)' }} />
              <stop offset="0.18" style={{ stopColor: 'var(--guide-edge-mid)' }} />
              <stop offset="0.82" style={{ stopColor: 'var(--guide-edge-mid)' }} />
              <stop offset="1" style={{ stopColor: 'var(--guide-spec)' }} />
            </linearGradient>
            {/* The edge sits just OUTSIDE the shape: the stroke is masked where the shape fills. */}
            <mask id={maskId} maskUnits="userSpaceOnUse" x={-4} y={-4} width={size.w + 8} height={total + 8}>
              <rect x={-4} y={-4} width={size.w + 8} height={total + 8} fill="#fff" />
              <path d={path} fill="#000" />
            </mask>
          </defs>
          <path d={path} fill="none" stroke={`url(#${edgeId})`} strokeWidth={2} mask={`url(#${maskId})`} />
        </svg>
      )}
      <div ref={contentRef} className="guide-bubble-content" style={{ marginTop: side === 'up' ? tail : 0 }}>
        <p id={`${id}-text`} className="guide-bubble-text" aria-live="polite">{text}</p>
        {drawn === 'pill' ? (
          <>
            <span className="guide-bubble-sep" aria-hidden="true" />
            <button type="button" className="guide-bubble-later" onClick={onLater}>{laterLabel}</button>
          </>
        ) : (
          <div className="guide-bubble-meta">
            {tag ? <span className="guide-bubble-tag">{tag}</span> : <span />}
            <button type="button" className="guide-bubble-later" onClick={onLater}>{laterLabel}</button>
          </div>
        )}
      </div>
    </div>
  );
}
