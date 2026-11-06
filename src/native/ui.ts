/**
 * The phone's chrome around the page: the launch screen, the status bar and the keyboard.
 *
 * The launch screen (capacitor.config.ts: launchAutoHide off) stays until the first real screen
 * has painted — src/socialMain.tsx calls firstPaint() from the same double-rAF that removes the
 * web's boot splash — so a cold start never shows a blank page. The status bar follows the
 * theme the member chose (index.css's data-theme): light text on the dark theme, dark on the
 * light one. On Android the bar itself is painted the page's own ground.
 */
import { Keyboard } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { NativePlatform } from '../lib/nativeBridge';

/** The page's ground behind the Android status bar, per look (src/lib/themeModes.ts THEME_CHROME). */
const THEME_GROUND = { dark: '#000000', light: '#F5F5F2', pink: '#FDE7F0', mono: '#000000' } as const;

export async function hideLaunchScreen(): Promise<void> {
  try {
    await SplashScreen.hide({ fadeOutDuration: 200 });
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

export function syncStatusBarWithTheme(platform: NativePlatform): void {
  const apply = () => {
    const theme = currentTheme();
    void StatusBar.setStyle({ style: theme === 'light' ? Style.Light : Style.Dark }).catch(() => undefined);
    if (platform === 'android') void StatusBar.setBackgroundColor({ color: THEME_GROUND[currentLook()] }).catch(() => undefined);
  };
  apply();
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-mode'] });
}

/** iOS shows a "Done" bar over the keyboard by default; the composer has its own controls. */
export function configureKeyboard(platform: NativePlatform): void {
  if (platform === 'ios') void Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => undefined);
}
