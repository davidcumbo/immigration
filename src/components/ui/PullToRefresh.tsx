import React from 'react';
import { Loader2 } from 'lucide-react';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { cn } from '../../lib/utils';

interface Props {
  onRefresh: () => void | Promise<void>;
  enabled?: boolean;
  children: React.ReactNode;
}

/**
 * Instagram-style "pull down at the top to refresh" for a page that scrolls at
 * the document level (see usePullToRefresh's own header comment). Renders a
 * small spinner that slides in from under the Navbar as the user pulls,
 * spins in place once released past the threshold, and springs back once
 * `onRefresh` resolves — it never moves/transforms `children` itself, so it's
 * safe to drop around an existing page's content without touching that
 * page's own (often carefully-tuned) layout.
 *
 * top-[calc(2rem+env(safe-area-inset-top))] matches Navbar's own height +
 * safe-area growth (Navigation.tsx) — the same clearance every ordinary page's
 * content already starts below (App.tsx's Layout), so the indicator appears
 * to slide out from directly under the nav bar instead of overlapping it.
 */
export function PullToRefresh({ onRefresh, enabled = true, children }: Props) {
  const { phase, pullDistance, threshold } = usePullToRefresh(onRefresh, { enabled });
  const active = phase !== 'idle';
  const spinning = phase === 'ready' || phase === 'refreshing';
  // Fully grown in by the time the indicator has traveled the trigger
  // threshold, so it reads as "ready" right when release would actually fire.
  const progress = Math.min(pullDistance / threshold, 1);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-[calc(2rem+env(safe-area-inset-top))] z-40 flex justify-center"
        style={{
          height: 0,
          transform: `translateY(${Math.max(pullDistance - 28, -28)}px)`,
          opacity: active ? progress : 0,
          transition: active ? 'none' : 'opacity 150ms ease-out, transform 150ms ease-out',
        }}
      >
        <div className="mt-2 flex h-8 w-8 items-center justify-center rounded-full bg-surface/95 shadow-md ring-1 ring-border backdrop-blur-sm">
          <Loader2
            size={16}
            strokeWidth={2.5}
            className={cn('text-accent', spinning && 'animate-spin')}
            style={spinning ? undefined : { transform: `rotate(${progress * 180}deg)` }}
          />
        </div>
      </div>
      {children}
    </>
  );
}
