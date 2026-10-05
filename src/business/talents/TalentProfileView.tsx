import { Link, useParams } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { Card, ErrorNote, PageHeader, Spinner } from '../ui';
import { useBusinessT } from '../i18n';
import { safeExternalHref } from '../../lib/safeUrl';
import { CvDocument } from '../../talentProfile/CvDocument';
import { CvFrame } from '../../talentProfile/CvFrame';
import type { TalentProfile } from '../../talentProfile/model';
import { useBusinessCvLabels } from '../talent/cvLabels';
import '../../talentProfile/cv.css';

/** The HIMMIH address next to this Business host (business.immitrip.com → immitrip.com). */
function himmihOrigin(): string {
  const { protocol, host } = window.location;
  return host.startsWith('business.') ? `${protocol}//${host.slice('business.'.length)}` : 'https://immitrip.com';
}

/**
 * One member's Professional Profile, as HIMMIH members see it: only contact details the member
 * made public, never references. The database records the view. To get in touch, the company
 * opens the member's HIMMIH profile and messages them there.
 */
export function TalentProfileView() {
  const { id } = useParams();
  const { organization } = useBusiness();
  const { t, locale } = useBusinessT();
  const labels = useBusinessCvLabels();
  const result = useRpc<TalentProfile & { member_id?: string }>('business_talent_view_profile',
    organization && id ? { p_org_id: organization.id, p_profile_id: id } : null);

  if (result.error) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader eyebrow={<Link to="/talents" className="hover:underline">{t('nav.talents')}</Link>} title={t('talents.unavailable')} />
        <ErrorNote message={result.error} />
      </div>
    );
  }
  const profile = result.data;
  if (!profile) return <Spinner />;
  const memberId = profile.member_id && /^[0-9a-f-]{36}$/i.test(profile.member_id) ? profile.member_id : null;
  return (
    <div className="flex flex-col gap-5" data-testid="business-talent-profile">
      <PageHeader eyebrow={<Link to="/talents" className="hover:underline">{t('nav.talents')}</Link>}
        title={profile.full_name || t('members.unnamed')} description={profile.headline ?? undefined}
        actions={memberId && (
          <a href={safeExternalHref(`${himmihOrigin()}/profile/${memberId}`)} target="_blank" rel="noopener noreferrer" className="biz-btn-primary">
            <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('talents.contact')}
          </a>
        )} />
      <Card>
        <div className="mx-auto w-full max-w-[810px] overflow-hidden rounded-lg bg-[#e9ecef] p-2">
          <CvFrame><CvDocument profile={profile} labels={labels} locale={locale} /></CvFrame>
        </div>
      </Card>
      <p className="text-xs text-biz-muted">{t('talents.viewPrivacy')}</p>
    </div>
  );
}
