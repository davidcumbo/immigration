/**
 * The native app (docs/mobile-app.md): the site's bundle, built by vite.app.config.ts into
 * dist-app/, inside a WebView of its own, with the phone's own sign-in, storage, links,
 * notifications and splash screen (src/native/).
 *
 * The WebView's origin is app.immitrip.com — a name the app gives its own files, not a host on
 * the internet: capacitor://app.immitrip.com on iOS, https://app.immitrip.com on Android. The
 * API and every picture are fetched from https://immitrip.com across that origin
 * (src/lib/platform.ts), which the Worker allows for exactly these two origins (worker/appCors.ts).
 *
 * The identifiers below (appId, appName) become the bundle id and the package name: fixed the
 * day the app is first uploaded to a store, so they are decided before that, never after.
 */
import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'com.immitrip.himmih',
  appName: 'HIMMIH TRIP',
  webDir: 'dist-app',
  server: {
    hostname: 'app.immitrip.com',
    androidScheme: 'https',
    iosScheme: 'capacitor',
    // Nothing else is ever shown inside the WebView: any other address opens the phone's browser.
    allowNavigation: [],
  },
  ios: {
    // The page draws edge to edge and keeps its own safe-area padding (index.css), as the installed web app does.
    contentInset: 'never',
    preferredContentMode: 'mobile',
    scrollEnabled: true,
    allowsLinkPreview: false,
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#000000',
  },
  plugins: {
    SplashScreen: {
      // Hidden by the app itself once the first screen has painted (src/native/ui.ts), never on a timer.
      launchAutoHide: false,
      backgroundColor: '#000000',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#000000',
    },
    Keyboard: {
      // The WebView itself shrinks above the keyboard, so the fixed bars and the composer rise with it.
      resize: KeyboardResize.Native,
      resizeOnFullScreen: true,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    // The browser's own fetch, so the AI answers keep streaming; the plugin's cannot stream.
    CapacitorHttp: { enabled: false },
    CapacitorCookies: { enabled: false },
  },
};

export default config;
