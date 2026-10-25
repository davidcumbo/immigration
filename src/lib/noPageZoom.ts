/**
 * The site never zooms (the owner, 2026-10-25: "não se pode ampliar ou realizar o zoom no site").
 *
 * Each document's viewport meta (maximum-scale=1, user-scalable=no) already stops pinch-zoom,
 * the zoom into a tapped field, and zoom in in-app browsers. iOS Safari ignores user-scalable
 * since iOS 10 and still pinch-zooms, so its own gesture events are cancelled here. Double-tap
 * zoom goes with `touch-action: manipulation` on the root. The story editor's pinch to scale and
 * turn reads pointer events, which this leaves alone.
 *
 * Framework-free: HIMMIH, HIMMIH Business and HIMMIH Ads all load it from their entries.
 */
export function installNoPageZoom(): void {
  const cancel = (event: Event) => event.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, cancel, { passive: false });
  }
  document.documentElement.style.touchAction = 'manipulation';
}
