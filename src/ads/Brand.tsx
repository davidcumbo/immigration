import { useAdsT } from './i18n';

/** HIMMIH mark (the platform's own icon) + the "HIMMIH Ads" product name — a brand, never translated. */
export function AdsLogo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <img src="/favicon.png" alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-md" />
      {!collapsed && (
        <span className="truncate font-display text-xl font-bold tracking-tight text-ads-text">
          HIMMIH <span className="text-ads-accent-text">Ads</span>
        </span>
      )}
    </span>
  );
}

/** Shown while the session is checked: the Ads brand only — never a glimpse of HIMMIH's social UI. */
export function OpeningAds({ label }: { label?: string }) {
  const { t } = useAdsT();
  return (
    <div className="platform-opening ads-root flex flex-col items-center justify-center gap-5 px-4" role="status" aria-live="polite">
      <AdsLogo />
      <div className="ads-progress ads-progress-indeterminate platform-progress w-40" aria-hidden="true"><span /></div>
      <p className="text-sm text-ads-muted">{label ?? t('shell.opening')}</p>
    </div>
  );
}
