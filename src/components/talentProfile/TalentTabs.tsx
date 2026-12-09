import { Link, NavLink } from 'react-router-dom';
import { Bookmark, Briefcase, FileText, IdCard } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';

/**
 * HIMMIH Talent's places on immitrip.com: jobs, applications and Professional Profile as
 * one row of tabs. Saved jobs sit in the page header (top-right), not in this row.
 */
const TABS = [
  { to: '/jobs', key: 'tpTabJobs', icon: Briefcase, end: true },
  { to: '/jobs/applications', key: 'tpTabApplications', icon: FileText, end: true },
  { to: '/jobs/profile', key: 'tpTabProfile', icon: IdCard, end: false },
] as const;

export const TALENT_SAVED_PATH = '/saved/all?filter=jobs';

/** Round header control — bookmark to the member's saved jobs (PageHeader `right`). */
export function TalentSavedHeaderButton() {
  const { t } = useLanguage();
  return (
    <Link
      to={TALENT_SAVED_PATH}
      className="ui-control"
      aria-label={t('tpTabSaved')}
      title={t('tpTabSaved')}
      data-guide="talent-saved"
    >
      <Bookmark size={18} aria-hidden="true" />
    </Link>
  );
}

export function TalentTabs({ signedIn }: { signedIn: boolean }) {
  const { t } = useLanguage();
  const tabs = signedIn ? TABS : TABS.slice(0, 1);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={t('tpTabsLabel')} className="-mx-1 mb-5 overflow-x-auto px-1 [scrollbar-width:none]">
      <ul className="flex w-max gap-2">
        {tabs.map(({ to, key, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              data-guide={to === '/jobs/profile' ? 'jobs-profile' : undefined}
              className={({ isActive }) => `inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm transition-colors ${
                isActive
                  ? 'border-transparent bg-accent font-black text-black hover:bg-accent-hover'
                  : 'border-border bg-surface-2 font-semibold text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={15} aria-hidden="true" />
              {t(key)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
