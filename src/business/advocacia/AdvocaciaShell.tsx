import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard } from 'lucide-react';
import { useBusinessT } from '../i18n';
import { AdvocaciaTabsNav } from './AdvocaciaTabsNav';

/**
 * Immigration practice hub frame.
 * Section tabs live here as this page's own chrome (Business shell topbar is
 * hidden on every page except Overview).
 */
export function AdvocaciaShell({ children }: { children: ReactNode }) {
  const { t } = useBusinessT();
  return (
    <div className="flex min-h-0 flex-col gap-5" data-testid="business-advocacia">
      <div className="dash flex min-w-0 flex-wrap items-center gap-2" data-testid="advocacia-page-header">
        <NavLink
          to="/"
          end
          className="dash-icon-btn shrink-0"
          title={t('advocacia.exitAdvocacia')}
          aria-label={t('advocacia.exitAdvocacia')}
          data-testid="advocacia-back-overview"
        >
          <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
        </NavLink>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <AdvocaciaTabsNav />
        </div>
      </div>
      {children}
    </div>
  );
}
