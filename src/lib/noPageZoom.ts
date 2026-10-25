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

/**
 * Undoes Safari's page zoom (the "aA" menu, up to 300 %, remembered per site), which no viewport
 * meta can refuse: the page lays out on a viewport narrower than the phone's screen and every
 * pixel is drawn larger. The owner's iPhone showed business.immitrip.com at 3.1× (2026-10-25: the
 * avatar, sized in px, grown as much as the logo, sized in rem — a page zoom, not a CSS rule)
 * while HIMMIH, opened as an installed app, had none.
 *
 * Seen as a viewport narrower than the screen; undone by laying the page out at the screen's own
 * width and scaling it by the inverse of the zoom, so it is drawn exactly as at 100 %. The zoom
 * is measured once, before the page is laid out again; a rotation only swaps the width. Phones
 * only: on a tablet a narrower window is Split View, not a zoom.
 */
export function undoBrowserPageZoom(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const longSide = Math.max(window.screen.width, window.screen.height);
  if (!meta || !shortSide || shortSide > 500 || !window.innerWidth) return;
  const landscape = () => window.innerWidth > window.innerHeight;
  const zoom = (landscape() ? longSide : shortSide) / window.innerWidth;
  if (zoom < 1.1) return;
  // WebKit scales no further down than 0.25.
  const scale = Math.max(0.25, Math.round((1000 / zoom)) / 1000);
  const apply = () => {
    meta.content = `width=${landscape() ? longSide : shortSide}, initial-scale=${scale}, minimum-scale=${scale}, maximum-scale=${scale}, user-scalable=no, viewport-fit=cover`;
  };
  apply();
  window.addEventListener('orientationchange', () => window.setTimeout(apply, 250));
}
