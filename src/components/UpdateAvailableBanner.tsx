import { useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { applyUpdate, isUpdateAvailable, subscribeToUpdateAvailable } from '../lib/serviceWorker';
import { useNetworkStatus } from '../lib/networkStatus';
import { useLanguage } from '../lib/LanguageContext';

/**
 * "Nova versão disponível — Atualizar" (Phase 7 §17). Renders in the SAME
 * fixed-top slot as OfflineIndicator, but only one of the two is ever
 * visible: connectivity is the more urgent thing to tell someone about, and
 * a page cannot fetch the new version while offline anyway, so this banner
 * defers to OfflineIndicator whenever the device isn't cleanly online.
 *
 * No auto-reload, no interrupting an in-progress action — this only ever
 * appears after the user's own tap on "Atualizar" (applyUpdate), never on
 * its own.
 */
export function UpdateAvailableBanner() {
  const available = useSyncExternalStore(subscribeToUpdateAvailable, isUpdateAvailable, isUpdateAvailable);
  const network = useNetworkStatus();
  const { t } = useLanguage();

  if (!available || network !== 'online') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-[#272729] px-4 py-2 text-center text-xs font-bold tracking-wide text-white"
    >
      <span>{t('newVersionAvailable') || 'Nova versão disponível.'}</span>
      <button
        type="button"
        onClick={applyUpdate}
        className="flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-accent-foreground transition-opacity hover:opacity-90"
      >
        <RefreshCw size={12} className="shrink-0" />
        {t('updateNow') || 'Atualizar'}
      </button>
    </div>
  );
}
