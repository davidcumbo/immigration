import { useEffect, useRef, useState, type ReactNode } from 'react';

const PAGE_WIDTH = 794;

/**
 * Shows the fixed-width CV page scaled to the space available, so a phone sees the whole page
 * rather than a horizontal scroll. Only the wrapper is scaled; the page keeps its print geometry.
 */
export function CvFrame({ children, maxScale = 1 }: { children: ReactNode; maxScale?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ scale: 1, height: 1123 });

  useEffect(() => {
    const measure = () => {
      const width = outer.current?.clientWidth ?? PAGE_WIDTH;
      const scale = Math.min(maxScale, width / PAGE_WIDTH);
      const height = (inner.current?.offsetHeight ?? 1123) * scale;
      setBox((current) => (Math.abs(current.scale - scale) < 0.001 && Math.abs(current.height - height) < 1 ? current : { scale, height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    if (outer.current) observer.observe(outer.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, [maxScale]);

  return (
    <div ref={outer} className="tp-frame" style={{ height: box.height }}>
      <div ref={inner} className="tp-frame-inner" style={{ transform: `scale(${box.scale})` }}>{children}</div>
    </div>
  );
}
