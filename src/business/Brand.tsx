import { useBusinessT } from './i18n';

/** HIMMIH mark + the "HIMMIH Business" product name — a brand, never translated. */
export function BusinessLogo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <img src="/favicon.png" alt="" width={28} height={28} className="h-7 w-7 max-w-none shrink-0 rounded-md" />
      {!collapsed && (
        <span className="biz-brand-name truncate font-display text-xl font-bold tracking-tight text-biz-text">
          HIMMIH <span className="text-biz-accent-text">Business</span>
        </span>
      )}
    </span>
  );
}

/** Shown while the session is checked: the Business brand only, never a glimpse of another product. */
export function OpeningBusiness({ label }: { label?: string }) {
  const { t } = useBusinessT();
  return (
    <div className="platform-opening biz-root flex flex-col items-center justify-center gap-5 px-4" role="status" aria-live="polite">
      <BusinessLogo />
      <div className="biz-progress biz-progress-indeterminate platform-progress w-40" aria-hidden="true"><span /></div>
      <p className="text-sm text-biz-muted">{label ?? t('shell.opening')}</p>
    </div>
  );
}
