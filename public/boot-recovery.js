/*
 * Last-resort recovery for a stale cached index.html.
 *
 * Every `pages:deploy` publishes freshly content-hashed chunk filenames, and
 * Cloudflare Pages only serves the CURRENT deployment's file set. A request for
 * a chunk from a previous deploy does not 404 — the SPA fallback answers it with
 * index.html and a 200. So a browser holding an older index.html asks for its
 * old entry chunk, is handed HTML with `content-type: text/html`, refuses to
 * execute it as a module, and the page stays blank. Nothing in the app can
 * recover from that: main.tsx (which already handles the same problem for
 * lazily-loaded ROUTE chunks, via vite:preloadError) is inside the very bundle
 * that failed to load.
 *
 * Hence this file: a plain classic script, loaded from a filename that never
 * changes, that runs before the module entry and reloads once if the entry
 * never arrives. It is a separate file rather than an inline <script> because
 * the CSP grants script-src 'self' and deliberately no 'unsafe-inline'.
 */
(function () {
  var KEY = 'boot-recovery-once';

  function recover() {
    try {
      // One reload per session. A genuinely broken deploy must fail visibly
      // rather than put the browser in a reload loop.
      if (sessionStorage.getItem(KEY)) return;
      sessionStorage.setItem(KEY, '1');
    } catch (e) {
      // Private mode with storage denied: better to reload once than to hang
      // on a blank page, and without storage there is no loop guard to lose.
    }
    window.location.reload();
  }

  // Capture phase: resource load errors do not bubble.
  window.addEventListener(
    'error',
    function (event) {
      var el = event.target;
      if (!el || el === window) return;
      var url = el.src || el.href || '';
      if ((el.tagName === 'SCRIPT' || el.tagName === 'LINK') && url.indexOf('/assets/') !== -1) {
        recover();
      }
    },
    true
  );

  // The MIME refusal above surfaces as an error event, but a module that fails
  // to resolve its imports rejects instead.
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    var message = (reason && (reason.message || reason.toString())) || '';
    if (/dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(message)) {
      recover();
    }
  });

  // Cleared by main.tsx once the app has actually mounted, so a later stale
  // load in the same long-lived tab still gets its own free reload.
  window.__clearBootRecovery = function () {
    try {
      sessionStorage.removeItem(KEY);
    } catch (e) {}
  };
})();
