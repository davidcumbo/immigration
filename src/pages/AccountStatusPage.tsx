import { useNavigate } from 'react-router-dom';
import { AccountStatus } from '../components/settings/AccountStatus';
import { PageHeader } from '../components/ui/PageHeader';
import { UiPage, UiShell } from '../components/ui/Surface';
import { useLanguage } from '../lib/LanguageContext';
import '../components/settings/settings.css';

/** Brief route `/account-status`: the same standing, locks, and appeal as Settings. */
export function AccountStatusPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  return (
    <UiPage>
      <UiShell className="settings-shell pb-16">
        <PageHeader showOnMobile onBack={() => navigate('/settings')} title={t('settingsAccountStatus')} />
        <AccountStatus />
      </UiShell>
    </UiPage>
  );
}
