import { NavLink } from 'react-router-dom';
import { DashTabs } from '../../dashboard/DashKit';
import { useBusinessT } from '../i18n';
import { ADVOCACIA_TABS } from './tabs';

/** Advocacia section tabs — page chrome inside AdvocaciaShell (shell topbar is Overview-only). */
export function AdvocaciaTabsNav() {
  const { t } = useBusinessT();
  return (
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
  );
}
