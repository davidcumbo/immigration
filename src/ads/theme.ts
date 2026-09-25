import { useEffect, useState } from 'react';

/**
 * Appearance for Ads Manager. Same mechanism HIMMIH uses (a `theme` value in localStorage and a
 * `data-theme` attribute on <html>) — not a second theme engine — but without HIMMIH's
 * ThemeContext, which reads the preference through the Supabase client Ads never loads.
 */
export type AdsTheme = 'dark' | 'light';
const KEY = 'theme';

export function readTheme(): AdsTheme {
  try {
    return window.localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: AdsTheme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#1a1a1b');
}

export function useAdsTheme(): [AdsTheme, (theme: AdsTheme) => void] {
  const [theme, setTheme] = useState<AdsTheme>(readTheme);
  useEffect(() => {
    applyTheme(theme);
    try {
      window.localStorage.setItem(KEY, theme);
    } catch {
      // A viewer preference only.
    }
  }, [theme]);
  return [theme, setTheme];
}
