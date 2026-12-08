/**
 * Legacy hook for content surfaces that previously injected a second face.
 * The platform now uses Inter only (self-hosted via platformFonts). Kept
 * idempotent so existing call sites stay safe without loading another family.
 */
export function loadEditorialFont(): void {
  if (typeof document === 'undefined') return;
  if (document.querySelector('[data-editorial-font]')) return;
  const marker = document.createElement('meta');
  marker.dataset.editorialFont = 'inter';
  document.head.appendChild(marker);
}
