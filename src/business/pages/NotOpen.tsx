import { Clock } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { logout } from '../api';
import { BusinessLogo } from '../Brand';
import { useBusinessT } from '../i18n';
import { navigateToTrustedBusinessOrigin, socialOrigin } from '../../lib/businessHandoff';

/** Signed in, but HIMMIH Business is not open to this account yet (rollout flag off, or blocked). */
export function NotOpen() {
  const { bootstrap, markSignedOut } = useBusiness();
  const { t } = useBusinessT();
  const blocked = Boolean(bootstrap?.access.blocked);
  return (
    <div className="biz-root flex flex-col items-center justify-center gap-6 px-4 text-center" data-testid="business-not-open">
      <BusinessLogo />
      <div className="biz-card w-full max-w-md p-6">
        <Clock className="mx-auto h-6 w-6 text-biz-accent-text" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-biz-text">{blocked ? t('notOpen.blockedTitle') : t('notOpen.title')}</h1>
        <p className="mt-2 text-sm text-biz-muted">{blocked ? t('notOpen.blockedBody') : t('notOpen.body')}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" className="biz-btn-primary" onClick={() => navigateToTrustedBusinessOrigin(`${socialOrigin()}/`)}>{t('account.backToHimmih')}</button>
          <button type="button" className="biz-btn" onClick={async () => { try { await logout(); } finally { markSignedOut(); } }}>{t('account.signOut')}</button>
        </div>
      </div>
    </div>
  );
}
