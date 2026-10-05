import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { completeNavigationOnNewVersion, watchForNewerVersion } from '../lib/deployFreshness';

/**
 * Keeps an open tab from running into a deploy it has not noticed.
 *
 * Renders nothing. While mounted it checks, quietly and rarely, whether a newer version of
 * the app has been published; once one has, the next move between pages is completed as a
 * full page load, so the person arrives where they were going on the new version instead of
 * on a screen whose code is no longer being served. It never reloads on its own in the
 * middle of a page — only as part of a navigation the person already asked for.
 */
export function DeployFreshness() {
  const { pathname } = useLocation();
  const mounted = useRef(false);

  useEffect(() => watchForNewerVersion(), []);

  useEffect(() => {
    // The first run is the page load itself, which is by definition the current version.
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    completeNavigationOnNewVersion();
  }, [pathname]);

  return null;
}
