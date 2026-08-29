/*
 * Retry behaviour for offline.html. A separate file, not an inline <script>,
 * because this origin's CSP is `script-src 'self'` with no 'unsafe-inline'
 * — the same reason public/boot-recovery.js exists as its own file.
 */
(function () {
  var button = document.getElementById('retry-button');
  if (button) {
    button.addEventListener('click', function () {
      window.location.reload();
    });
  }
})();
