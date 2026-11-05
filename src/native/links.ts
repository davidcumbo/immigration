/**
 * Links on the phone: a web address the app opens for the member (a specialist's site, the
 * Stripe checkout for a consultation, the store page) goes to the in-app browser sheet
 * (@capacitor/browser: SFSafariViewController / a Chrome Custom Tab — the system's browser,
 * with its own cookies, never the app's WebView); a link to the site that the OS hands the
 * app (a universal link, an App Link) becomes a navigation inside it.
 */
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { emitOpenPath, type NativeShareData } from '../lib/nativeBridge';
import { SITE_ORIGIN } from '../lib/platform';
import { sitePathFromUrl } from './paths';

export async function openExternal(href: string): Promise<void> {
  await Browser.open({ url: href, presentationStyle: 'popover' });
}

export async function shareNative(data: NativeShareData): Promise<boolean> {
  try {
    const { value } = await Share.canShare();
    if (!value) return false;
    await Share.share({ title: data.title, text: data.text, url: data.url, dialogTitle: data.title });
    return true;
  } catch {
    // Dismissed, or no sheet on this phone: the caller falls back to copying the link.
    return false;
  }
}

/** Paths the OS asks the app to open: the one it was launched with, then every later one. */
export async function watchAppUrls(): Promise<void> {
  const open = (url: string | undefined) => {
    const path = url ? sitePathFromUrl(url, SITE_ORIGIN) : null;
    if (path) emitOpenPath(path);
  };
  try {
    open((await App.getLaunchUrl())?.url);
  } catch {
    // No launch URL: an ordinary tap on the icon.
  }
  await App.addListener('appUrlOpen', ({ url }) => open(url));
}

/** Runs `onResume` each time the app returns to the foreground. */
export async function watchResume(onResume: () => void): Promise<void> {
  await App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) onResume();
  });
}
