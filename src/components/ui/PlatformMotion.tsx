import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type HTMLAttributes, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { motionSprings } from '../../lib/motion';
import { applyStoredReduceMotion, reduceMotionChosen, subscribeReduceMotion } from '../../lib/reduceMotion';
import { applyStoredDataSaver, applyStoredHdrLimit } from '../../lib/dataUsage';
import { installPageSpring, installViewportReveals } from '../../lib/viewportMotion';
import '../../styles/platformMotion.css';

const preference = '(prefers-reduced-motion: reduce)';
function subscribe(callback: () => void) {
  const stopOwn = subscribeReduceMotion(callback);
  if (typeof window.matchMedia !== 'function') return stopOwn;
  const media = window.matchMedia(preference);
  media.addEventListener('change', callback);
  return () => {
    stopOwn();
    media.removeEventListener('change', callback);
  };
}

/**
 * Reacts to device preference changes while the platform is open, and to the member's own switch
 * (Settings › Acessibilidade; src/lib/reduceMotion.ts). SSR stays still.
 */
export function usePlatformReducedMotion() {
  return useSyncExternalStore(subscribe,
    () => typeof window.matchMedia !== 'function' || window.matchMedia(preference).matches || reduceMotionChosen(),
    () => true);
}

export function PlatformMotionProvider({ children }: { children: ReactNode }) {
  const reduced = usePlatformReducedMotion();
  // The remembered switch reaches <html> before the first animation would start.
  useLayoutEffect(() => {
    applyStoredReduceMotion();
    applyStoredHdrLimit();
    applyStoredDataSaver();
  }, []);
  useEffect(() => {
    if (reduced) return;
    const root = document.getElementById('root');
    if (root) return installViewportReveals(root);
  }, [reduced]);
  return <MotionConfig reducedMotion={reduced ? 'always' : 'never'} transition={motionSprings.panel}>{children}</MotionConfig>;
}

/** Animate the committed page without remounting it or retaining the previous route. */
export function RouteTransition({ children, transitionKey, className }: {
  children: ReactNode; transitionKey: string; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePlatformReducedMotion();
  useLayoutEffect(() => {
    const element = ref.current;
    if (reduced || typeof element?.animate !== 'function') return;
    return installPageSpring(element);
  }, [transitionKey, reduced]);
  // Fixed and sticky furniture is kept outside the animated content.
  return <div ref={ref} className={className} data-motion-route="">{children}</div>;
}

/** An existing feed/list wrapper can opt into the shared, one-time viewport reveal. */
export function Reveal({ children, immediate = false, ...props }: HTMLAttributes<HTMLDivElement> & { immediate?: boolean }) {
  return <div {...props} data-motion-reveal={immediate ? 'managed' : ''}>{children}</div>;
}
