/*
 * Launch screen switch for the installed app (index.html's #boot-splash).
 *
 * Runs synchronously in <head>, before the body's first paint, and does two things:
 *  1. Applies the member's theme to <html> (same 'theme' key, looks and dark default as
 *     src/lib/themeModes.ts), so the launch screen — and the app behind it —
 *     never flashes the other mode.
 *  2. Marks a home-screen launch (display-mode: standalone, or iOS's legacy
 *     navigator.standalone), which is what makes #boot-splash visible at all.
 *     A plain browser tab never sees it.
 *
 * A separate file rather than an inline <script> because the CSP grants
 * script-src 'self' and deliberately no 'unsafe-inline' — the inline version
 * this replaces was blocked in production, so the launch screen never showed.
 *
 * src/lib/bootSplash.ts removes the screen once the app has painted. The timer
 * at the end is the insurance against a load so broken that never happens.
 */
(function () {
  var root = document.documentElement;
  try {
    // The same mapping as src/lib/themeModes.ts (themeModes.test.ts keeps them equal): Pink is
    // the light theme with the pink palette, Preto e branco the dark theme with no colour.
    var stored = localStorage.getItem('theme');
    var look = stored === 'light' || stored === 'pink' || stored === 'mono' ? stored : 'dark';
    root.dataset.theme = look === 'light' || look === 'pink' ? 'light' : 'dark';
    if (look === 'pink' || look === 'mono') root.dataset.mode = look;
    var chrome = document.querySelector('meta[name="theme-color"]');
    var chromeColour = { dark: '#000000', light: '#F5F5F2', pink: '#FDE7F0', mono: '#000000' }[look];
    if (chrome) chrome.setAttribute('content', chromeColour);
  } catch (e) { /* storage blocked: the dark default in src/index.css stands */ }

  var standalone = false;
  try {
    standalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
  } catch (e) { /* matchMedia unavailable: no launch screen */ }
  if (!standalone) return;

  // Mid-session document reloads (deploy freshness, stale chunk, SW update,
  // error-boundary retry) must NOT paint the airplane splash again. Keys match
  // src/lib/bootSplashSession.ts. sessionStorage survives reload; kill clears it.
  var skipSplash = false;
  try {
    if (sessionStorage.getItem('himmih:boot-splash:suppress-once') === '1') {
      sessionStorage.removeItem('himmih:boot-splash:suppress-once');
      skipSplash = true;
    }
    if (sessionStorage.getItem('himmih:boot-splash:shown') === '1') {
      skipSplash = true;
    }
  } catch (e) { /* storage blocked: show splash once as before */ }
  if (skipSplash) return;

  root.setAttribute('data-standalone-boot', '1');

  // Fallback: Home usually releases earlier once two posts are painted. Keep a
  // longer ceiling so a slow first page still has room before we force-remove.
  window.setTimeout(function () {
    var el = document.getElementById('boot-splash');
    if (el) el.remove();
  }, 15000);
})();
