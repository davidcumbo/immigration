/**
 * Removes index.html's static #boot-splash (see its own comment there for the
 * full rationale) once the real app has actually painted. Fades out first
 * (matches the CSS transition on .boot-splash-hidden) rather than vanishing
 * instantly, so there's a crossfade instead of a hard cut between the static
 * launch screen and the live app.
 *
 * Safe to call more than once, and safe to call when the element was never
 * present (a plain browser tab — see index.html's <head> script, which only
 * ever adds it for standalone/home-screen launches) or already removed by its
 * own 8s fallback timeout.
 */
export function hideBootSplash(): void {
  const el = document.getElementById('boot-splash');
  if (!el) return;
  el.classList.add('boot-splash-hidden');
  window.setTimeout(() => el.remove(), 250);
}
