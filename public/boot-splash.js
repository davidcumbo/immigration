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

  // Mid-session reloads (Atualizar, F5, error retry) must NOT paint the airplane
  // splash again. Keys match src/lib/bootSplashSession.ts — sessionStorage only
  // (never localStorage): survives reload; kill clears → cold start shows once.
  var skipSplash = false;
  try {
    if (sessionStorage.getItem('bootSplashSuppressOnce') === '1') {
      sessionStorage.removeItem('bootSplashSuppressOnce');
      skipSplash = true;
    }
    if (sessionStorage.getItem('bootSplashSession') === 'shown') {
      skipSplash = true;
    }
  } catch (e) { /* storage blocked: show splash once as before */ }
  if (skipSplash) {
    // Instant hide before paint — do not set data-standalone-boot (CSS keeps display:none).
    var hidden = document.getElementById('boot-splash');
    if (hidden) hidden.remove();
    return;
  }

  root.setAttribute('data-standalone-boot', '1');

  // Same as /compose (CreatePostModal): paint html/body with the splash canvas so
  // iOS safe-area / overscroll never flashes Layout `bg-background` as a pale
  // strip under the home indicator while the airplane splash is up.
  // This script runs in <head>, so body may not exist yet — apply when it does.
  var splashBg = { dark: '#000000', light: '#FFFFFF', pink: '#FDE7F0', mono: '#000000' }[look];
  function paintSplashCanvas() {
    try {
      root.style.backgroundColor = splashBg;
      if (document.body) document.body.style.backgroundColor = splashBg;
      // Dots from the first standalone frame — never wait for React to arm them
      // (that mid-wait pop reads as a flicker).
      var splash = document.getElementById('boot-splash');
      if (splash) splash.setAttribute('data-boot-waiting', '1');
    } catch (e) { /* ignore */ }
  }
  paintSplashCanvas();
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', paintSplashCanvas, { once: true });
  }
  // Decode the mark before first paint when the browser allows it — avoids an
  // empty canvas then a logo pop (the other common open flicker).
  try {
    var mark = new Image();
    mark.decoding = 'sync';
    mark.src = '/icons/himmih-splash-mark.png';
    if (typeof mark.decode === 'function') mark.decode().catch(function () { /* ignore */ });
  } catch (e) { /* ignore */ }

  // Safety ceiling only — Home dismisses when ≥2 posts are ready
  // (src/lib/bootSplash.ts + Feed.tsx). Must NOT cut the wait short, or the
  // member lands on a feed still painting cards. 20s covers a broken Home.
  window.setTimeout(function () {
    try { sessionStorage.setItem('bootSplashSession', 'shown'); } catch (e) { /* ignore */ }
    var el = document.getElementById('boot-splash');
    if (el) el.remove();
  }, 20000);
})();
