import { useState, useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { applyUpdate, isUpdateAvailable, subscribeToUpdateAvailable } from '../lib/serviceWorker';
import {
  applyDeployUpdate,
  isDeployUpdateAvailable,
  subscribeToDeployUpdate,
} from '../lib/deployFreshness';
import { DEPLOY_UPDATE_FLAG } from '../lib/chunkRecovery';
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

function clearUpdateSignals(): void {
  try {
    sessionStorage.removeItem(DEPLOY_UPDATE_FLAG);
  } catch {
    /* ignore */
  }
}

/**
 * "Nova versão disponível — Atualizar".
 * Sits BELOW the site navbar (same height as `.site-navbar`), never over it.
 * Tap runs a real upgrade (SW skipWaiting + reload, or deploy reload) and the
 * banner is gone after the new build boots (in-memory flags reset).
 */
export function UpdateAvailableBanner() {
  const available = useSyncExternalStore(subscribeAppUpdate, isAppUpdateAvailable, isAppUpdateAvailable);
  const network = useNetworkStatus();
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);

  if (!available || network !== 'online') return null;

  const onUpdate = () => {
    if (busy) return;
    setBusy(true);
    clearUpdateSignals();
    // Prefer SW skipWaiting when a waiting worker exists; otherwise plain reload
    // onto the new Pages deploy — both paths suppress the cold-start splash.
    // applyUpdate itself falls back to reload if nothing is waiting.
    if (isUpdateAvailable()) applyUpdate();
    else applyDeployUpdate();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="update-available-banner"
      data-updating={busy ? '1' : '0'}
      className="fixed inset-x-0 top-[calc(2rem+env(safe-area-inset-top,0px))] z-40 flex items-center justify-center gap-3 border-b border-white/10 bg-[#272729] px-4 py-2 text-center text-xs font-bold tracking-wide text-white"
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
          ? (t('updatingNow') || t('updateNow') || 'A atualizar…')
          : (t('updateNow') || 'Atualizar')}
      </button>
    </div>
  );
}
