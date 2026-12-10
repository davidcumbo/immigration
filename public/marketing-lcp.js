/*
 * Decide BEFORE first paint whether the static marketing LCP shell should show.
 * Sets html[data-marketing-lcp] when on `/` with no Supabase session in localStorage.
 * Signed-in Home must never flash the join collage. External file for CSP.
 */
(function () {
  var path = location.pathname || '/';
  if (path !== '/' && path !== '') return;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (!key || key.indexOf('auth-token') === -1) continue;
      var raw = localStorage.getItem(key);
      if (raw && raw.indexOf('access_token') !== -1) return;
    }
  } catch (e) { /* storage blocked — still show marketing shell */ }
  document.documentElement.setAttribute('data-marketing-lcp', '1');
})();
