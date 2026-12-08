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
        <div className="biz-action-row px-0 py-0">
          <div className="biz-action-row-main flex min-w-0 items-start gap-3">
            <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-biz-accent-text" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-bold text-biz-text">{t('getStarted.createTitle')}</h2>
              <p className="mt-1 text-sm text-biz-muted">{t('getStarted.createBody')}</p>
            </div>
          </div>
          {bootstrap?.access.can_create_organization && (
            <div className="biz-action-row-actions">
              <Link to="/new" className="biz-btn-primary" data-guide="biz-create-org">{t('getStarted.createButton')}</Link>
            </div>
          )}
        </div>
      </Card>
      <p className="text-sm text-biz-muted">{t('getStarted.joinHint')}</p>
    </div>
  );
}
