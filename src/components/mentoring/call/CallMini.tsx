import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { MicOff } from 'lucide-react';
import { useLanguage } from '../../../lib/LanguageContext';
import { STORY_DESKTOP_BREAKPOINT } from '../../story/useStoryBox';
import { cornerPosition, isTap, nearestCorner, type Bounds, type Corner } from './callLayout';

/** The phone's safe-area insets in pixels, read through a probe — CSS knows them, JavaScript does not. */
function readSafeInsets(): { top: number; bottom: number } {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = { top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0 };
  probe.remove();
  return insets;
}

const PHONE = { width: 112, height: 160 };
const DESKTOP = { width: 176, height: 248 };
const MARGIN = 12;
/** The top bar (2rem, App.tsx) and the phone's bottom bar (1.25rem + 44px pill + gap, BottomNav): the window stays clear of both. */
const NAVBAR_PX = 32;
const BOTTOM_NAV_PX = 72; // 1.25rem + 44px pill + 0.5rem gap (matches App.tsx)

interface Layout {
  size: { width: number; height: number };
  bounds: Bounds;
}

function readLayout(): Layout {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw >= STORY_DESKTOP_BREAKPOINT) {
    return { size: DESKTOP, bounds: { left: 24, top: NAVBAR_PX + 24, right: vw - 24, bottom: vh - 24 } };
  }
  const insets = readSafeInsets();
  return {
    size: PHONE,
    bounds: { left: MARGIN, top: insets.top + NAVBAR_PX + MARGIN, right: vw - MARGIN, bottom: vh - insets.bottom - BOTTOM_NAV_PX - MARGIN },
  };
}

/**
 * Where the window was left, for the rest of the tab: minimising again finds it in the same
 * corner. It starts bottom right, over the page's content and clear of its header's buttons
 * (measured: top right covered the dashboard's settings and sign-out).
 */
let lastCorner: Corner = 'bottom-right';

/**
 * The call, minimised — the floating call window (the owner, 2026-10-17): a small
 * floating picture over whatever page the person went to, the call going on — sound and all —
 * underneath. Dragged anywhere, it settles in the nearest corner clear of the bars; tapped, it
 * opens the call full screen again.
 */
export function CallMini({ name, children, muted, onExpand }: { name: string; children: ReactNode; muted: boolean; onExpand: () => void }) {
  const { t } = useLanguage();
  const [layout, setLayout] = useState<Layout | null>(null);
  const [corner, setCorner] = useState<Corner>(lastCorner);
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const [settling, setSettling] = useState(false);
  const start = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  /** A drag ends in a click the browser sends anyway: that one click is not a tap. */
  const justDragged = useRef(false);

  useLayoutEffect(() => {
    const read = () => setLayout(readLayout());
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);

  useEffect(() => {
    lastCorner = corner;
  }, [corner]);

  if (!layout) return null;
  const position = drag ?? cornerPosition(corner, layout.size, layout.bounds);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, y: event.clientY, left: position.left, top: position.top, moved: false };
    setSettling(false);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const from = start.current;
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.moved && isTap(dx, dy)) return;
    from.moved = true;
    setDrag({
      left: Math.min(Math.max(from.left + dx, 0), window.innerWidth - layout.size.width),
      top: Math.min(Math.max(from.top + dy, 0), window.innerHeight - layout.size.height),
    });
  };
  const onPointerUp = () => {
    const from = start.current;
    start.current = null;
    if (!from?.moved) return;
    justDragged.current = true;
    if (drag) setCorner(nearestCorner(drag, layout.size, layout.bounds));
    setSettling(true);
    setDrag(null);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('mentoringExpandCall').replace('{name}', name)}
      // The tap is a click — a finger, a mouse, a keyboard or a screen reader alike; the drag is the pointer's alone.
      onClick={() => {
        if (justDragged.current) {
          justDragged.current = false;
          return;
        }
        onExpand();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onExpand();
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-settling={settling ? 'true' : undefined}
      data-liquid="dark"
      className="call-float fixed z-[9000] cursor-pointer overflow-hidden rounded-[14px] border border-white/25 bg-[#131315] shadow-[0_6px_22px_rgba(0,0,0,0.32)]"
      style={{ left: position.left, top: position.top, width: layout.size.width, height: layout.size.height }}
    >
      {children}
      {muted && (
        <span className="ui-liquid ui-liquid--dark absolute bottom-2 left-2 z-10 grid h-7 w-7 place-items-center rounded-full text-white" aria-label={t('mentoringMicOffState')}>
          <MicOff size={14} aria-hidden="true" />
        </span>
      )}
    </div>
  );
}
