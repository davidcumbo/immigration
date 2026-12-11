import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { completeNavigationOnNewVersion, watchForNewerVersion } from '../lib/deployFreshness';

/**
 * Watches for a newer Pages deploy and surfaces the update pill.
 *
 * Renders nothing. Never forces `location.reload()` on route change — that
 * re-painted the airplane splash mid-browse. `completeNavigationOnNewVersion`
 * only refreshes the banner subscription; the member taps Atualizar (or meets
 * the idle auto-reload exception).
 */
export function DeployFreshness() {
  const { pathname } = useLocation();
  const mounted = useRef(false);

  useEffect(() => watchForNewerVersion(), []);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    completeNavigationOnNewVersion();
  }, [pathname]);

  return null;
}
