import { WifiOff, RefreshCw } from 'lucide-react';
import { useNetworkStatus } from '../lib/networkStatus';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

/**
 * The ONE global connectivity indicator (Phase 6 §12) — components render
 * cached data quietly and rely on this single banner to say so, rather than
 * each screen inventing its own offline treatment or, worse, every failed
 * query popping its own toast. Nothing here is dismissible: it reflects live
 * state from useNetworkStatus() and disappears on its own once resolved.
 *
 * Mounted in-flow at the top of `<main>` (same slot as UpdateAvailableBanner),
 * sticky under the site navbar — never a fixed strip under the status bar.
 */
export function OfflineIndicator({
  underNavbar = true,
}: {
  underNavbar?: boolean;
}) {
  const state = useNetworkStatus();
  const { t } = useLanguage();

  if (state === 'online') return null;

  const isOffline = state === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      data-under-navbar={underNavbar ? '1' : '0'}
      className={cn(
        'sticky z-40 flex w-full items-center justify-center gap-2 px-4 py-2 text-center text-xs font-bold tracking-wide text-white',
        underNavbar
          ? 'top-[calc(2rem+env(safe-area-inset-top,0px))]'
          : 'top-[env(safe-area-inset-top,0px)] md:top-[calc(2rem+env(safe-area-inset-top,0px))]',
        isOffline ? 'bg-[#272729]' : 'bg-cta text-cta-foreground',
      )}
    >
      {isOffline ? (
        <>
          <WifiOff size={14} className="shrink-0" />
          {t('offlineBannerOffline') || 'Sem ligação à internet — a mostrar conteúdo guardado.'}
        </>
      ) : (
        <>
          <RefreshCw size={14} className="shrink-0 animate-spin" />
          {t('offlineBannerReconnecting') || 'A restabelecer ligação...'}
        </>
      )}
    </div>
  );
}
