/**
 * The phone's chrome around the page: the launch screen, the status bar and the keyboard.
 *
 * The launch screen (capacitor.config.ts: launchAutoHide off) stays until Home has drawn the
 * first two posts (src/lib/bootSplash.ts → firstPaint via dismissSplashLayers) — never on
 * React's first paint alone (that flash is forbidden). The status bar follows the
 * theme the member chose (index.css's data-theme): light text on the dark theme, dark on the
 * light one. On Android the bar itself is painted the page's own ground. Shorts hide the bar
 * entirely (setStatusBarHidden) so battery/network/clock never sit over the video.
 */
import { Keyboard } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { NativePlatform } from '../lib/nativeBridge';

/** The page's ground behind the Android status bar, per look (src/lib/themeModes.ts THEME_CHROME). */
const THEME_GROUND = { dark: '#000000', light: '#F5F5F2', pink: '#FDE7F0', mono: '#000000' } as const;

let statusBarHidden = false;
let themePlatform: NativePlatform | null = null;

export async function hideLaunchScreen(): Promise<void> {
  try {
    // Feed is already painted under the OS splash (bootSplash two-post gate +
    // double rAF). Zero fade — a second 200ms fade on top of the web splash
    // fade (or onto a settling column) reads as a professional-grade flicker.
    await SplashScreen.hide({ fadeOutDuration: 0 });
  } catch {
    // Already hidden, or no launch screen on this platform.
  }
}

function currentTheme(): 'dark' | 'light' {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/** The look on <html>: Pink and Preto e branco sit on light/dark with a `data-mode`. */
function currentLook(): keyof typeof THEME_GROUND {
  const mode = document.documentElement.dataset.mode;
  return mode === 'pink' || mode === 'mono' ? mode : currentTheme();
}

function applyStatusBarTheme(platform: NativePlatform): void {
  if (statusBarHidden) return;
  const theme = currentTheme();
  void StatusBar.setStyle({ style: theme === 'light' ? Style.Light : Style.Dark }).catch(() => undefined);
  if (platform === 'android') void StatusBar.setBackgroundColor({ color: THEME_GROUND[currentLook()] }).catch(() => undefined);
}

export function syncStatusBarWithTheme(platform: NativePlatform): void {
  themePlatform = platform;
  applyStatusBarTheme(platform);
  new MutationObserver(() => applyStatusBarTheme(platform)).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-mode'],
  });
}

/** Immersive Shorts: hide battery/network/clock; restore theme paint when shown again. */
export function setStatusBarHidden(hidden: boolean): void {
  statusBarHidden = hidden;
  if (hidden) {
    void StatusBar.hide().catch(() => undefined);
    return;
  }
  void StatusBar.show()
    .catch(() => undefined)
    .then(() => {
      if (themePlatform) applyStatusBarTheme(themePlatform);
    });
}

/** iOS shows a "Done" bar over the keyboard by default; the composer has its own controls. */
export function configureKeyboard(platform: NativePlatform): void {
  if (platform === 'ios') void Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => undefined);
}
