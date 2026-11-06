/*
 * Language switch for the static article that dist/about.html, terms.html, privacy.html,
 * cookies.html and accessibility.html carry (written at build time by
 * scripts/prerender-static-pages.ts; the article is Portuguese, the page's <html lang>).
 *
 * That article exists so a crawler that does not run JavaScript reads the whole page, and so a
 * Portuguese-speaking visitor sees text at once instead of waiting for the app. A visitor whose
 * language is another of the ones the app offers would see Portuguese flash before the app speaks
 * theirs — so for them the article is hidden here, before the first paint.
 *
 * The choice is the app's own (src/lib/i18n/language.ts, resolveInitialLanguage): a stored
 * 'language' wins, else the first browser language the app offers, else English. A test runs this
 * file against that function.
 *
 * An external file, not an inline <script>: the CSP grants script-src 'self' and no 'unsafe-inline'.
 */
(function () {
  var root = document.documentElement;
  var supported = ['en', 'pt', 'fr', 'es', 'sw'];
  var wanted = 'en';
  var stored = null;
  try { stored = localStorage.getItem('language'); } catch (e) { /* storage blocked: detect */ }
  if (stored && supported.indexOf(stored) !== -1) {
    wanted = stored;
  } else {
    var candidates = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (var i = 0; i < candidates.length; i++) {
      if (!candidates[i]) continue;
      var primary = String(candidates[i]).split('-')[0].toLowerCase();
      if (supported.indexOf(primary) !== -1) { wanted = primary; break; }
    }
  }
  if (wanted !== (root.getAttribute('lang') || 'pt')) root.setAttribute('data-seo-hide', '');
})();
