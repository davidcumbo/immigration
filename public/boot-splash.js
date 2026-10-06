/*
 * Launch screen switch for the installed app (index.html's #boot-splash).
 *
 * Runs synchronously in <head>, before the body's first paint, and does two things:
 *  1. Applies the member's theme to <html> (same 'theme' key and dark default as
 *     src/lib/ThemeContext.tsx), so the launch screen — and the app behind it —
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
    var theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
    root.dataset.theme = theme;
    var chrome = document.querySelector('meta[name="theme-color"]');
    if (chrome) chrome.setAttribute('content', theme === 'light' ? '#F5F5F2' : '#000000');
  } catch (e) { /* storage blocked: the dark default in src/index.css stands */ }

  var standalone = false;
  try {
    standalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
  } catch (e) { /* matchMedia unavailable: no launch screen */ }
  if (!standalone) return;
  root.setAttribute('data-standalone-boot', '1');

  window.setTimeout(function () {
    var el = document.getElementById('boot-splash');
    if (el) el.remove();
  }, 8000);
})();
