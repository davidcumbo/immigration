import type { ReactNode } from 'react';

/**
 * Immigration practice hub frame.
 * Section tabs live in the Business top bar (AdvocaciaTabsNav) while on /advocacia/*.
 */
export function AdvocaciaShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-col gap-5" data-testid="business-advocacia">
      {children}
    </div>
  );
}
