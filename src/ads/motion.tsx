import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import './motion.css';
import { installPageSpring, installViewportReveals } from '../lib/viewportMotion';

/** Shared viewport behavior; only content elements are animated. */
export function PlatformMotionProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let stop = () => {};
    const update = () => {
      stop();
      stop = preference?.matches ? () => {} : installViewportReveals(document.body);
    };
    update();
    preference?.addEventListener('change', update);
    return () => { stop(); preference?.removeEventListener('change', update); };
  }, []);
  return children;
}

/** Spring the current route without keeping old content or remounting forms. */
export function RouteTransition({ children, transitionKey, className }: {
  children: ReactNode; transitionKey: string; className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (element) return installPageSpring(element);
  }, [transitionKey]);
  return <div ref={container} className={className}>{children}</div>;
}
