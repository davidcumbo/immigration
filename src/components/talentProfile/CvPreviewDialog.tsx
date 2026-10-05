import { Modal } from '../ui/Modal';
import { useLanguage } from '../../lib/LanguageContext';
import { CvDocument } from '../../talentProfile/CvDocument';
import { CvFrame } from '../../talentProfile/CvFrame';
import { audienceView, type TalentProfile } from '../../talentProfile/model';
import { useCvLabels } from './useCvLabels';
import '../../talentProfile/cv.css';

/**
 * "What the organization will receive": the member's own profile as a recruiter sees it (contact
 * details they keep hidden are left out, as the database does for the application snapshot).
 * Loaded on demand, so the jobs page does not carry the CV templates until someone opens it.
 */
export default function CvPreviewDialog({ profile, onClose }: { profile: TalentProfile; onClose(): void }) {
  const { t } = useLanguage();
  const { labels, locale } = useCvLabels();
  return (
    <Modal title={t('tpApplyPreviewTitle')} onClose={onClose} wide>
      <p className="mb-3 text-sm text-muted-foreground">{t('tpApplyPreviewHint')}</p>
      {/* ui-embed: the dialog's own type rules (surface.css) stop at embedded content, so the CV
          keeps its printed look inside the sheet. */}
      <div className="ui-embed overflow-hidden rounded-2xl bg-[#e9ecef] p-2">
        <CvFrame><CvDocument profile={audienceView(profile, 'recruiter')} labels={labels} locale={locale} /></CvFrame>
      </div>
    </Modal>
  );
}
