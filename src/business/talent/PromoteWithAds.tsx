import { Megaphone } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { useBusinessT } from '../i18n';
import { safeExternalHref } from '../../lib/safeUrl';
import { adsAccountUrl } from '../adsProduct/adsLink';

/**
 * "Promote with HIMMIH Ads" on an open job: opens the Ads campaign builder on an advertiser
 * account the recruiter can already write campaigns on, with the job as reference. Ads re-checks
 * everything (ads_talent_job_reference); no candidate data ever leaves Talent.
 */
export function PromoteWithAds({ jobId }: { jobId: string }) {
  const { organization, bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const enabled = bootstrap?.flags['business.adsIntegration.enabled'] === true || Boolean(bootstrap?.access.is_staff);
  const targets = useRpc<Array<{ id: string; name: string }>>('business_ads_promote_targets', organization && enabled ? { p_org_id: organization.id } : null);
  const accounts = targets.data ?? [];
  if (!enabled || accounts.length === 0) return null;
  if (accounts.length === 1) {
    return (
      <a href={safeExternalHref(adsAccountUrl(accounts[0].id, jobId))} target="_blank" rel="noopener noreferrer" className="biz-btn">
        <Megaphone className="h-4 w-4" aria-hidden="true" />{t('talent.promoteWithAds')}
      </a>
    );
  }
  return (
    <details className="relative">
      <summary className="biz-btn cursor-pointer list-none"><Megaphone className="h-4 w-4" aria-hidden="true" />{t('talent.promoteWithAds')}</summary>
      <ul className="absolute right-0 z-20 mt-1 w-64 rounded-lg border border-biz-border bg-biz-surface p-1 shadow-lg">
        {accounts.map((account) => (
          <li key={account.id}>
            <a href={safeExternalHref(adsAccountUrl(account.id, jobId))} target="_blank" rel="noopener noreferrer"
              className="block truncate rounded px-3 py-2 text-sm text-biz-text hover:bg-biz-hover">{account.name}</a>
          </li>
        ))}
      </ul>
    </details>
  );
}
