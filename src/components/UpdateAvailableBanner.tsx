import { useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { applyUpdate, isUpdateAvailable, subscribeToUpdateAvailable } from '../lib/serviceWorker';
import {
  applyDeployUpdate,
  isDeployUpdateAvailable,
  subscribeToDeployUpdate,
} from '../lib/deployFreshness';
import { useNetworkStatus } from '../lib/networkStatus';
import { useLanguage } from '../lib/LanguageContext';

function subscribeAppUpdate(onStoreChange: () => void): () => void {
  const offSw = subscribeToUpdateAvailable(onStoreChange);
  const offDeploy = subscribeToDeployUpdate(onStoreChange);
  return () => {
    offSw();
    offDeploy();
  };
}

function isAppUpdateAvailable(): boolean {
  return isUpdateAvailable() || isDeployUpdateAvailable();
}

/**
 * "Nova versão disponível — Atualizar". Fixed-top pill (same slot as OfflineIndicator).
 * Never auto-reloads while browsing — only the member's tap (or the narrow idle
 * exception in deployFreshness) upgrades. Tap suppresses the airplane splash.
 */
export function UpdateAvailableBanner() {
  const available = useSyncExternalStore(subscribeAppUpdate, isAppUpdateAvailable, isAppUpdateAvailable);
  const network = useNetworkStatus();
  const { t } = useLanguage();

  if (!available || network !== 'online') return null;

  const onUpdate = () => {
    // Prefer SW skipWaiting when a waiting worker exists; otherwise plain reload
    // onto the new Pages deploy — both paths suppress the cold-start splash.
    if (isUpdateAvailable()) applyUpdate();
    else applyDeployUpdate();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="update-available-banner"
      className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-[#272729] px-4 py-2 text-center text-xs font-bold tracking-wide text-white"
    >
      <span>{t('newVersionAvailable') || 'Nova versão disponível'}</span>
      <button
        type="button"
        onClick={onUpdate}
        data-testid="update-available-action"
        className="flex items-center gap-1.5 rounded-full bg-cta px-3 py-1 text-cta-foreground transition-opacity hover:opacity-90"
      >
        <RefreshCw size={12} className="shrink-0" />
        {t('updateNow') || 'Atualizar'}
      </button>
    </div>
  );
}
