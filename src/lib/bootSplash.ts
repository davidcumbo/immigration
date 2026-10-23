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

/**
 * Removes the static article (#seo-static) that dist/about.html, terms.html, privacy.html,
 * cookies.html and accessibility.html carry above the empty #root (src/lib/staticPages.ts: the
 * page's whole text for crawlers that do not run JavaScript, and for the first paint).
 *
 * Called by the route that draws the same page once it has painted (SitePageRoute), by App on any
 * other route, and by socialMain a few seconds after the first render whatever happens — so a slow or
 * failed page chunk can never leave a frozen article over a working app. If the app never starts,
 * nothing calls it: the article stays, which is the right fallback. Safe to call when it is not there.
 */
export function removeSeoStatic(): void {
  document.getElementById('seo-static')?.remove();
}
