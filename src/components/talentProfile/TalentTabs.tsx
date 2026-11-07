import { NavLink } from 'react-router-dom';
import { Bookmark, Briefcase, FileText, IdCard } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';

/**
 * HIMMIH Talent's four places on immitrip.com, one row of tabs on every Talent page:
 * jobs, the member's applications, their saved jobs (the Saved page, filtered) and their
 * Professional Profile.
 */
const TABS = [
  { to: '/jobs', key: 'tpTabJobs', icon: Briefcase, end: true },
  { to: '/jobs/applications', key: 'tpTabApplications', icon: FileText, end: true },
  { to: '/saved/all?filter=jobs', key: 'tpTabSaved', icon: Bookmark, end: true },
  { to: '/jobs/profile', key: 'tpTabProfile', icon: IdCard, end: false },
] as const;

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
                  ? 'border-transparent bg-[#1d9bf0] font-black text-black hover:bg-[#1a8cd8]'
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
