import { useState, useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { isAppUpdateAvailable, performAppUpdate, subscribeAppUpdate } from '../lib/appUpdate';
import {
  isUpdateBannerSuppressed,
  subscribeUpdateBannerSuppressed,
} from '../lib/updateBannerGate';
import { useNetworkStatus } from '../lib/networkStatus';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

function subscribeBanner(onStoreChange: () => void): () => void {
  const offUpdate = subscribeAppUpdate(onStoreChange);
  const offGate = subscribeUpdateBannerSuppressed(onStoreChange);
  return () => {
    offUpdate();
    offGate();
  };
}

function bannerVisible(): boolean {
  return isAppUpdateAvailable() && !isUpdateBannerSuppressed();
}

/**
 * "Nova versão disponível — Atualizar".
 *
 * Mounted in-flow at the top of `<main>` (Layout), sticky under the fixed
 * site navbar — never a second fixed strip under the status bar. Tap runs
 * `performAppUpdate` (SW + owned-cache clear + reload); the pill is gone on
 * the fresh boot. Hidden while an error screen already offers Atualizar.
 */
export function UpdateAvailableBanner({
  underNavbar = true,
}: {
  /** When true, sticky top clears `.site-navbar`. Immersive phone uses safe-area only until md. */
  underNavbar?: boolean;
}) {
  const available = useSyncExternalStore(subscribeBanner, bannerVisible, bannerVisible);
  const network = useNetworkStatus();
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);

  if (!available || network !== 'online') return null;

  const onUpdate = () => {
    if (busy) return;
    setBusy(true);
    void performAppUpdate().catch(() => {
      // Last resort — never leave the member staring at a spinning button.
      setBusy(false);
      void performAppUpdate();
    });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="update-available-banner"
      data-updating={busy ? '1' : '0'}
      data-under-navbar={underNavbar ? '1' : '0'}
      className={cn(
        'sticky z-40 flex w-full items-center justify-center gap-3 border-b border-white/10 bg-[#272729] px-4 py-2 text-center text-xs font-bold tracking-wide text-white',
        underNavbar
          ? 'top-[calc(2rem+env(safe-area-inset-top,0px))]'
          : 'top-[env(safe-area-inset-top,0px)] md:top-[calc(2rem+env(safe-area-inset-top,0px))]',
      )}
    >
      <span>{t('newVersionAvailable') || 'Nova versão disponível'}</span>
      <button
        type="button"
        onClick={onUpdate}
        disabled={busy}
        aria-busy={busy}
        data-testid="update-available-action"
        className="flex items-center gap-1.5 rounded-full border border-white/25 bg-black px-3 py-1 text-white transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        <RefreshCw size={12} className={`shrink-0${busy ? ' animate-spin' : ''}`} aria-hidden="true" />
        {busy
          ? (t('updatingNow') || 'A atualizar…')
          : (t('updateNow') || t('appUpdateAction') || 'Atualizar')}
      </button>
    </div>
  );
}
