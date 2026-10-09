import { Link, useParams } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { ErrorNote, PageHeader, Spinner } from '../ui';
import { useBusinessT } from '../i18n';
import { himmihProfileHref } from '../himmih';
import { safeExternalHref } from '../../lib/safeUrl';
import { CvDocument } from '../../talentProfile/CvDocument';
import { CvFrame } from '../../talentProfile/CvFrame';
import type { TalentProfile } from '../../talentProfile/model';
import { useBusinessCvLabels } from '../talent/cvLabels';
import '../../talentProfile/cv.css';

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
  const profileHref = himmihProfileHref(profile.member_id);
  return (
    <div className="flex flex-col gap-5" data-testid="business-talent-profile">
      <PageHeader eyebrow={<Link to="/talents" className="hover:underline">{t('nav.talents')}</Link>}
        title={profileHref ? (
          <a href={safeExternalHref(profileHref)} target="_blank" rel="noopener noreferrer" className="hover:underline" title={t('talents.openProfile')}>
            {profile.full_name || t('members.unnamed')}
          </a>
        ) : (profile.full_name || t('members.unnamed'))}
        description={profile.headline ?? undefined}
        actions={profileHref && (
          <a href={safeExternalHref(profileHref)} target="_blank" rel="noopener noreferrer" className="biz-btn-primary">
            <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('talents.contact')}
          </a>
        )} />
      {/* The CV page on its own, no card or frame around it. */}
      <div className="mx-auto w-full max-w-[794px] overflow-hidden rounded-md">
        <CvFrame><CvDocument profile={profile} labels={labels} locale={locale} /></CvFrame>
      </div>
      <p className="text-xs text-biz-muted">{t('talents.viewPrivacy')}</p>
    </div>
  );
}
