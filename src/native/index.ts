/**
 * The native app's start (docs/mobile-app.md). Called by src/main.tsx inside the phone's WebView
 * only, before the application loads, so that everything the application later asks of the
 * bridge (src/lib/nativeBridge.ts) is already in place — above all the session's storage,
 * which the Supabase client reads the moment it is created.
 *
 * Each step is its own try: a plugin that fails (a keychain that refuses, a missing Google id)
 * costs that one feature, never the start of the app. The web build never includes this file.
 */
import { App } from '@capacitor/app';
import { installNativeBridge } from '../lib/nativeBridge';
import { nativePlatform } from '../lib/platform';
import { initializeSocialLogin, nativeSignIn, nativeSignInProviders } from './auth';
import { openExternal, shareNative, watchAppUrls, watchResume } from './links';
import { startPush } from './push';
import { prepareSecureSessionStorage } from './sessionStorage';
import { configureKeyboard, hideLaunchScreen, setStatusBarHidden, syncStatusBarWithTheme } from './ui';
import { enforceMinimumVersion, isRecheckDue } from './version';

export async function startNative(): Promise<void> {
  const platform = nativePlatform();
  if (!platform) return;

  const sessionStorage = await prepareSecureSessionStorage();
  const appVersion = await App.getInfo().then((info) => info.version).catch(() => '0.0.0');

  const signInProviders = nativeSignInProviders(platform);
  try {
    await initializeSocialLogin(platform, signInProviders);
  } catch (error) {
    console.warn('native sign-in: not available', (error as Error)?.message);
    signInProviders.length = 0;
  }

  const push = startPush(platform, appVersion);

  installNativeBridge({
    platform,
    appVersion,
    sessionStorage,
    signInProviders,
    firstPaint: () => {
      void hideLaunchScreen();
    },
    setStatusBarHidden,
    openUrl: openExternal,
    share: shareNative,
    signIn: nativeSignIn,
    push,
  });

  try {
    syncStatusBarWithTheme(platform);
    configureKeyboard(platform);
  } catch (error) {
    console.warn('native chrome: not applied', (error as Error)?.message);
  }

  void watchAppUrls().catch(() => undefined);
  void enforceMinimumVersion(appVersion, platform);
  void watchResume(() => {
    if (isRecheckDue()) void enforceMinimumVersion(appVersion, platform);
  }).catch(() => undefined);
}
