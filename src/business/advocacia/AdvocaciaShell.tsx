import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Scale } from 'lucide-react';
import { DashTabs } from '../../dashboard/DashKit';
import { PageHeader } from '../ui';
import { useBusinessT } from '../i18n';
import { ADVOCACIA_TABS } from './tabs';

/**
 * Immigration practice hub for the organization.
 * Panfilo.ai (same Business agent) lives in the first tab; Sala do Caso and casais stay beside it.
 */
export function AdvocaciaShell({ children }: { children: ReactNode }) {
  const { t } = useBusinessT();
  return (
    <div className="flex min-h-0 flex-col gap-4" data-testid="business-advocacia">
      <PageHeader
        eyebrow={<Scale className="h-4 w-4 text-biz-accent-text" aria-hidden="true" />}
        title={t('advocacia.title')}
        description={t('advocacia.lead')}
      />
      <div className="dash max-w-full">
        <DashTabs label={t('advocacia.tabsLabel')}>
          {ADVOCACIA_TABS.map((tab) => (
            <NavLink
              key={tab.id}
              to={tab.to}
              end={tab.end ?? false}
              className="dash-tab"
              data-testid={`advocacia-tab-${tab.id}`}
            >
              {t(tab.label)}
            </NavLink>
          ))}
        </DashTabs>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
