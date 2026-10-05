import { useEffect, useState } from 'react';

/**
 * Appearance for HIMMIH Business. Same mechanism HIMMIH uses (a `theme` value in localStorage and a
 * `data-theme` attribute on <html>) — not a second theme engine — but without HIMMIH's
 * ThemeContext, which reads the preference through the Supabase client Business never loads.
 */
export type BusinessTheme = 'dark' | 'light';
const KEY = 'theme';

export function readTheme(): BusinessTheme {
  try {
    return window.localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: BusinessTheme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#000000');
}

export function useBusinessTheme(): [BusinessTheme, (theme: BusinessTheme) => void] {
  const [theme, setTheme] = useState<BusinessTheme>(readTheme);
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
