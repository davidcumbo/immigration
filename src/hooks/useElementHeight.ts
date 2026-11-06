import { useLayoutEffect, useState } from 'react';

/**
 * The height of an element, kept up to date as it changes (rows added, text wrapping on a narrower screen): `null` until it
 * has been measured or while it is not on the page (a transform on it or on an ancestor does not change the figure). Give the returned callback to the element's `ref`, so the measuring
 * starts whenever the element mounts (a tab's content is not there at first). It is read before the first paint, so a
 * surface sized by it never shows a frame at the wrong size.
 */
export function useElementHeight<T extends HTMLElement>(): readonly [(element: T | null) => void, number | null] {
  const [element, setElement] = useState<T | null>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!element) {
      setHeight(null);
      return undefined;
    }
    // The layout height, not the bounding rect: the rect carries the route transition's scale, so a card measured while the page
    // is still springing in would come out a few pixels short and stay that way (a transform does not wake the observer).
    const measure = () => setHeight(element.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return [setElement, height] as const;
}
