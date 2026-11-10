/**
 * Immersive Shorts: the video fills the phone edge-to-edge and the system status bar
 * (battery, network, clock) is hidden while a Short is on screen.
 *
 * On the native app the bridge calls Capacitor StatusBar.hide/show. On the web the
 * same enter/leave still marks <html>, so layout can rely on one flag; browsers that
 * refuse to hide their chrome simply keep drawing under a translucent bar
 * (index.html already uses apple-mobile-web-app-status-bar-style=black-translucent
 * and viewport-fit=cover).
 *
 * Depth-counted so a profile viewer modal opened over /shorts (or the reverse) does
 * not restore the bar until the last immersive surface has closed.
 */
import { nativeBridge } from './nativeBridge';

let depth = 0;

export function enterShortsImmersive(): void {
  depth += 1;
  if (depth !== 1) return;
  document.documentElement.dataset.shortsImmersive = '1';
  nativeBridge()?.setStatusBarHidden(true);
}

export function leaveShortsImmersive(): void {
  if (depth === 0) return;
  depth -= 1;
  if (depth !== 0) return;
  delete document.documentElement.dataset.shortsImmersive;
  nativeBridge()?.setStatusBarHidden(false);
}

/** Test seam. */
export function resetShortsImmersive(): void {
  depth = 0;
  delete document.documentElement.dataset.shortsImmersive;
}
