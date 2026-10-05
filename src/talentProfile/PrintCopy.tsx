import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The copy of a CV that the browser prints (cv.css, "Printing"). Mounted only while a page shows
 * a CV, so printing any other page is unaffected.
 */
export function PrintCopy({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.body.classList.add('tp-print');
    return () => document.body.classList.remove('tp-print');
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(<div className="tp-print-only">{children}</div>, document.body);
}
