const EDITORIAL_FONT_URL =
  'https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Newsreader:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&display=swap';

/**
 * Newsreader typesets content only — post slides, story polls, the journey report — while
 * the interface uses the system font; Caveat writes the signature on the like's stamp
 * (components/ui/ApprovedStamp). Their one stylesheet is therefore added after the first render
 * instead of blocking every page's first paint from index.html, and each font's file is only
 * fetched when text in it is drawn. `display=swap` shows the fallback until it arrives.
 * Idempotent.
 */
export function loadEditorialFont(): void {
  if (typeof document === 'undefined' || document.querySelector('link[data-editorial-font]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = EDITORIAL_FONT_URL;
  link.dataset.editorialFont = '';
  document.head.appendChild(link);
}
