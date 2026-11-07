import { Link } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { PendingInvitations } from '../Invitations';
import { Card, PageHeader } from '../ui';
import { useBusinessT } from '../i18n';

/** A signed-in user with no organization yet: accept an invitation or create one. */
export function GetStarted() {
  const { bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const name = bootstrap?.access.display_name;
  return (
    <div className="flex flex-col gap-5" data-testid="business-get-started">
      <PageHeader title={name ? t('getStarted.titleNamed', { name }) : t('getStarted.title')} description={t('getStarted.description')} />
      <PendingInvitations />
      <Card>
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-biz-accent-text" aria-hidden="true" />
            <div>
              <h2 className="font-bold text-biz-text">{t('getStarted.createTitle')}</h2>
              <p className="mt-1 text-sm text-biz-muted">{t('getStarted.createBody')}</p>
            </div>
          </div>
          {bootstrap?.access.can_create_organization && <Link to="/new" className="biz-btn-primary" data-guide="biz-create-org">{t('getStarted.createButton')}</Link>}
        </div>
      </Card>
      <p className="text-sm text-biz-muted">{t('getStarted.joinHint')}</p>
    </div>
  );
}
