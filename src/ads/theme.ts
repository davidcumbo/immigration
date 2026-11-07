import { useSyncExternalStore } from 'react';
import { applyThemeToDocument, isTheme, type Theme } from '../lib/themeModes';

/**
 * Appearance for Ads Manager. Same mechanism HIMMIH uses (a `theme` value in localStorage and the
 * `data-theme` / `data-mode` attributes on <html>, src/lib/themeModes.ts) — not a second theme engine —
 * but without HIMMIH's ThemeContext, which reads the preference through the Supabase client Ads never
 * loads.
 *
 * The look belongs to the HIMMIH account (profiles.theme) and Ads Manager always follows it (the
 * owner, 2026-11-07): dark, light, pink or mono. It arrives as `?theme=` on the link from immitrip.com
 * (first paint already right), then from `ads_account_preferences` — at every load and whenever the tab
 * comes back into view (AdsContext) — and a look chosen here is saved to the account
 * (`ads_set_account_theme`), so immitrip.com, Business and Ads show the same look.
 */
export type AdsTheme = Theme;
const KEY = 'theme';

function store(theme: AdsTheme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // A viewer preference only.
  }
}

export function readTheme(search: string = typeof window === 'undefined' ? '' : window.location.search): AdsTheme {
  const carried = new URLSearchParams(search).get('theme');
  if (isTheme(carried)) {
    store(carried);
    return carried;
  }
  try {
    const stored = window.localStorage.getItem(KEY);
    return isTheme(stored) ? stored : 'dark';
  } catch {
    return 'dark';
  }
}

/** Drops `?theme=` from the address bar once read, like `?lang=`. */
export function forgetCarriedTheme(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('theme')) return;
  url.searchParams.delete('theme');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

export function applyTheme(theme: AdsTheme): void {
  applyThemeToDocument(theme);
}

// One look for the whole app, so the account can change it from anywhere.
let current: AdsTheme | null = null;
const listeners = new Set<() => void>();
const snapshot = (): AdsTheme => (current ??= readTheme());
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sets the look on this device; `onThemePicked` hooks (the account save) run only for the reader's own pick. */
export function setAdsTheme(theme: AdsTheme): void {
  if (!isTheme(theme) || theme === snapshot()) return;
  current = theme;
  applyTheme(theme);
  store(theme);
  listeners.forEach((listener) => listener());
}

const pickListeners = new Set<(theme: AdsTheme) => void>();
/** Called when the READER chooses a look in Ads (not when the account sets it). */
export function onThemePicked(listener: (theme: AdsTheme) => void): () => void {
  pickListeners.add(listener);
  return () => pickListeners.delete(listener);
}

export function useAdsTheme(): [AdsTheme, (theme: AdsTheme) => void] {
  const theme = useSyncExternalStore(subscribe, snapshot, snapshot);
  const pick = (next: AdsTheme) => {
    setAdsTheme(next);
    pickListeners.forEach((listener) => listener(next));
  };
  return [theme, pick];
}
