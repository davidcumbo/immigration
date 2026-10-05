import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IdCard, Pencil, Printer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import { JobCardSkeleton } from '../components/ui/Skeleton';
import { useCvLabels } from '../components/talentProfile/useCvLabels';
import { CvDocument } from '../talentProfile/CvDocument';
import { CvFrame } from '../talentProfile/CvFrame';
import { PrintCopy } from '../talentProfile/PrintCopy';
import type { TalentProfile } from '../talentProfile/model';
import '../talentProfile/cv.css';

/**
 * immitrip.com/jobs/profile/:id — a Professional Profile its owner made public, for signed-in
 * HIMMIH members with the link (the route itself requires a session). The database decides what
 * is returned (talent_profile_get_public): nothing for a private or recruiters-only profile, and
 * for a public one only the contact details marked public and never references.
 */
export function TalentProfileViewPage() {
  const { id } = useParams();
  const { t } = useLanguage();
  const { labels, locale } = useCvLabels();
  const [profile, setProfile] = useState<TalentProfile | null | undefined>(undefined);
  const [own, setOwn] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { setProfile(null); return; }
    void supabase.rpc('talent_profile_get_public', { p_profile_id: id }).then(({ data, error }) => {
      if (!alive) return;
      const value = error || !data ? null : (data as unknown as TalentProfile);
      // The owner gets their own full profile back (it carries the contact visibilities).
      setOwn(Boolean(value && value.phone_visibility !== undefined && value.phone_visibility !== null));
      setProfile(value);
    });
    return () => { alive = false; };
  }, [id]);

  if (profile === undefined) return <div className="ui-shell"><JobCardSkeleton /></div>;
  if (profile === null) {
    return (
      <div className="ui-shell">
        <PageHeader title={t('tpTitle')} backTo="/jobs" />
        <UiEmptyState icon={<IdCard size={28} />} title={t('tpViewNotFound')} desc={t('tpViewNotFoundDesc')}
          action={<Link to="/jobs" className="ui-pill">{t('talentBackToJobs')}</Link>} />
      </div>
    );
  }
  return (
    <div className="ui-shell ui-shell--wide">
      <PageHeader title={profile.full_name || t('tpTitle')} backTo="/jobs" />
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        {own && (
          <Link to="/jobs/profile" className="ui-pill ui-pill--keep-label"><Pencil size={15} aria-hidden="true" /><span className="ui-pill-label">{t('tpEditProfile')}</span></Link>
        )}
        <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => window.print()}>
          <Printer size={15} aria-hidden="true" /><span className="ui-pill-label">{t('tpPrint')}</span>
        </button>
      </div>
      <div className="mx-auto max-w-[820px] overflow-hidden rounded-2xl border border-border bg-[#e9ecef] p-2 sm:p-3">
        <CvFrame><CvDocument profile={profile} labels={labels} locale={locale} /></CvFrame>
      </div>
      <PrintCopy><CvDocument profile={profile} labels={labels} locale={locale} /></PrintCopy>
    </div>
  );
}
