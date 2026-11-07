import { useSyncExternalStore } from 'react';
import { applyThemeToDocument, isTheme, type Theme } from '../lib/themeModes';

/**
 * Appearance for HIMMIH Business. Same mechanism HIMMIH uses (a `theme` value in localStorage and a
 * `data-theme` attribute on <html>) — not a second theme engine — but without HIMMIH's
 * ThemeContext, which reads the preference through the Supabase client Business never loads.
 *
 * The look belongs to the HIMMIH account (profiles.theme) and Business always follows it (the owner,
 * 2026-11-07): dark, light, pink or mono (src/lib/themeModes.ts). It arrives as `?theme=` on the link
 * from immitrip.com (first paint already right), then from business_bootstrap — at every load and
 * whenever the tab comes back into view — and a change made in Business is saved back to the account
 * (BusinessContext), so immitrip.com, Business and Ads show the same look.
 */
export type BusinessTheme = Theme;
const KEY = 'theme';

export function readTheme(search: string = typeof window === 'undefined' ? '' : window.location.search): BusinessTheme {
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

export function applyTheme(theme: BusinessTheme): void {
  applyThemeToDocument(theme);
}

function store(theme: BusinessTheme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // A viewer preference only.
  }
}

// One theme for the whole app, so the account preference can change it from anywhere.
let current: BusinessTheme | null = null;
const listeners = new Set<() => void>();
const snapshot = (): BusinessTheme => (current ??= readTheme());
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sets the theme on this device; `onChange` hooks (the account save) run only for the reader's own pick. */
export function setBusinessTheme(theme: BusinessTheme): void {
  if (!isTheme(theme) || theme === snapshot()) return;
  current = theme;
  applyTheme(theme);
  store(theme);
  listeners.forEach((listener) => listener());
}

const pickListeners = new Set<(theme: BusinessTheme) => void>();
/** Called when the READER switches the theme in Business (not when the account sets it). */
export function onThemePicked(listener: (theme: BusinessTheme) => void): () => void {
  pickListeners.add(listener);
  return () => pickListeners.delete(listener);
}

export function useBusinessTheme(): [BusinessTheme, (theme: BusinessTheme) => void] {
  const theme = useSyncExternalStore(subscribe, snapshot, snapshot);
  const pick = (next: BusinessTheme) => {
    setBusinessTheme(next);
    pickListeners.forEach((listener) => listener(next));
  };
  return [theme, pick];
}
