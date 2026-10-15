import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type Listener = (visible: boolean) => void;
/** Two observers for the entire list, independent of the number of loaded pages. */
function sharedObserver(rootMargin: string) {
  const listeners = new Map<Element, Listener>();
  let observer: IntersectionObserver | undefined;
  return (element: Element, listener: Listener) => {
    if (typeof IntersectionObserver === 'undefined') { listener(true); return () => {}; }
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin });
    listeners.set(element, listener);
    observer.observe(element);
    return () => {
      listeners.delete(element);
      observer?.unobserve(element);
      if (!listeners.size) { observer?.disconnect(); observer = undefined; }
    };
  };
}
const observeNear = sharedObserver('800px 0px');
const observeVisible = sharedObserver('0px');

/** Retain editors and open dialogs until the reader finishes the interaction. */
function hasInteraction(element: HTMLElement): boolean {
  if (element.contains(document.activeElement)) return true;
  if (element.querySelector('[role="dialog"], [aria-modal="true"], [aria-expanded="true"], [contenteditable="true"]')) return true;
  return Array.from(element.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))
    .some(field => field.value !== field.defaultValue);
}

/**
 * Mount heavy cards only around the viewport. Measured slots preserve scroll position;
 * card data/likes stay in the feed cache, and active editors are never recycled.
 * Retained slots (ads) mount on demand and keep their original exposure lifecycle.
 */
export function ViewportFeedItem({ children, initial = false, retain = false, estimate = 440, onVisible }: {
  children: ReactNode; initial?: boolean; retain?: boolean; estimate?: number; onVisible?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useRef(estimate);
  const near = useRef(initial);
  const interacted = useRef(false);
  const visibleCallback = useRef(onVisible);
  visibleCallback.current = onVisible;
  const seen = useRef(false);
  const inViewport = useRef(false);
  const [mounted, setMounted] = useState(initial);
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const reportVisible = () => {
    if (inViewport.current && mountedRef.current && !seen.current && ref.current?.childElementCount) {
      seen.current = true;
      visibleCallback.current?.();
    }
  };

  useEffect(() => {
    const node = ref.current!;
    const update = () => {
      if (near.current || interacted.current || (mountedRef.current && (
        retain || hasInteraction(node) || document.querySelector('[role="dialog"], [aria-modal="true"]')
      ))) setMounted(true);
      else { if (node.childElementCount) height.current = node.offsetHeight; setMounted(false); }
    };
    const stopNear = observeNear(node, value => { near.current = value; update(); });
    const stopVisible = observeVisible(node, value => {
      inViewport.current = value;
      reportVisible();
    });
    const afterFocus = () => queueMicrotask(update);
    const keepInteraction = () => { interacted.current = true; };
    const keepCarousel = (event: Event) => {
      if (event.target instanceof HTMLElement && event.target.scrollLeft !== 0) interacted.current = true;
    };
    node.addEventListener('click', keepInteraction, true);
    node.addEventListener('scroll', keepCarousel, true);
    node.addEventListener('focusout', afterFocus);
    node.addEventListener('change', update);
    const mutations = new MutationObserver(() => { if (!near.current) update(); });
    mutations.observe(node, { childList: true, subtree: true });
    return () => {
      stopNear(); stopVisible(); mutations.disconnect();
      node.removeEventListener('click', keepInteraction, true);
      node.removeEventListener('scroll', keepCarousel, true);
      node.removeEventListener('focusout', afterFocus); node.removeEventListener('change', update);
    };
  }, [retain]);

  useLayoutEffect(() => {
    if (!mounted || !ref.current) return;
    const node = ref.current;
    reportVisible();
    const measure = () => { height.current = node.offsetHeight; };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [mounted]);

  return <div ref={ref} data-feed-slot="" style={{ display: 'flow-root', minHeight: mounted ? undefined : height.current }}>
    {mounted ? children : null}
  </div>;
}
