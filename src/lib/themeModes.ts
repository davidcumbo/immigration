/**
 * The four looks a member can give immitrip.com (Settings › Aparência): Escuro, Claro, Pink and
 * Preto e branco (the owner, 2026-11-06).
 *
 * Pink and Preto e branco are not separate stylesheets. Each sits on one of the two themes the
 * whole platform is already written for, and only changes its colours:
 *  - Pink is the light theme (`data-theme="light"`) with the pink palette (`data-mode="pink"`);
 *  - Preto e branco is the dark theme (`data-theme="dark"`) with every colour removed
 *    (`data-mode="mono"`: a grayscale filter on <html>, photos and videos included).
 * So every rule written for `[data-theme="light"]` / the dark default keeps working in them, and
 * code that only knows dark and light (the native status bar, Turnstile, HIMMIH Ads and Business)
 * gets the base theme from `baseTheme`.
 *
 * Shared by ThemeContext, the account sync and public/boot-splash.js (which repeats this mapping
 * in plain JS because it runs before the bundle; themeModes.test.ts keeps the two equal).
 */

export const THEMES = ['dark', 'light', 'pink', 'mono'] as const;
export type Theme = (typeof THEMES)[number];
export type BaseTheme = 'dark' | 'light';

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

/** The dark/light theme a look is built on. */
export function baseTheme(theme: Theme): BaseTheme {
  return theme === 'light' || theme === 'pink' ? 'light' : 'dark';
}

/** The browser's own bar (meta theme-color), the colour behind the page while it loads. */
export const THEME_CHROME: Readonly<Record<Theme, string>> = {
  dark: '#000000',
  light: '#F5F5F2',
  pink: '#FDE7F0',
  mono: '#000000',
};

/** The theme this device remembers, or the dark default. Tolerates a storage that refuses. */
export function storedTheme(): Theme {
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('theme') : null;
    return isTheme(stored) ? stored : 'dark';
  } catch {
    return 'dark';
  }
}

/** Puts a look on <html>: the base theme, the mode on top of it, and the browser bar's colour. */
export function applyThemeToDocument(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = baseTheme(theme);
  if (theme === 'pink' || theme === 'mono') root.dataset.mode = theme;
  else delete root.dataset.mode;
  root.ownerDocument.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_CHROME[theme]);
}

/** The next look in the menu's appearance tile: Escuro → Claro → Pink → Preto e branco → Escuro. */
export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
}
