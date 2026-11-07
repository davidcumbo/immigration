# Institutional pages — About, Terms, Privacy, Cookies, Accessibility

`/about`, `/terms`, `/privacy`, `/cookies` and `/accessibility` are one content model, drawn twice:
by React (the app) and, at build time, as static HTML that Google and link previews read without
running JavaScript. This note is how it works, how to change it, and what to check after a deploy.

> Status: implemented on the feature branch, **not deployed**. A deploy needs the owner's explicit approval.

## Why static HTML

HIMMIH is a single-page app: every URL answered with the same `index.html` — the home page's title,
description and `<link rel="canonical" href="https://immitrip.com/">` — and only after the JavaScript ran
did `/about` become "About". To a crawler that reads the first response, `/about` was a copy of the
home page. Now each of the five pages has its own file with its own head and its whole article.

(Every other public route — `/jobs/:id`, `/specialists/:id`, … — still has the home canonical in its first
response. See "Next steps".)

## Where things live

| What | Where |
| --- | --- |
| The words, in `pt` `en` `fr` `es` `sw` (one model, plain data) | `src/content/legal/{about,terms,privacy,cookies,accessibility}.ts` |
| Types (`SitePage`, `Block`) and the registry (`SITE_PAGES`, `SITE_PATHS`) | `src/content/legal/types.ts`, `index.ts` |
| Words around the content (breadcrumb, buttons, dates) | `src/content/legal/ui.ts` |
| Dates of last edit — the page, `dateModified` and the sitemap's `<lastmod>` | `src/content/legal/dates.ts` |
| Contact addresses, brand, company details | `src/content/legal/entity.ts` |
| Inline marks (`**bold**`, `[label](target)`) → tokens, never HTML | `src/content/legal/inline.ts` |
| The page, as React | `src/components/legal/SitePageView.tsx` + `legal.css` |
| The route (bar, hash scroll, removes the static layer) | `src/pages/SitePageRoute.tsx` (the five `*Page.tsx` are one-liners) |
| Title, description, canonical, Open Graph, `twitter:*` card tags, JSON-LD | `src/lib/pageSeo.ts` |
| Static HTML (head swap + article layer) | `src/lib/staticPages.ts`, run by `scripts/prerender-static-pages.ts` |
| Language switch for the static layer | `public/seo-static.js` |
| Social card (1200 × 630) | `public/og/himmih.png` |
| Founder photo (re-encoded, no EXIF/GPS) | `public/people/david-cumbo.jpg` |

## How the static pages are made

`npm run build` / `build:web` / `pages:deploy` / `cf:deploy` run `vite build` and then
`npm run build:seo` (`tsx scripts/prerender-static-pages.ts dist`). It reads the **built**
`dist/index.html` (so the hashed bundles are the current ones) and writes `dist/about.html`,
`terms.html`, `privacy.html`, `cookies.html`, `accessibility.html`. Cloudflare serves `/about` from
`about.html`.

Each file is `index.html` with:

- its own `<title>`, `description`, `canonical`, `og:*`, `twitter:*` and a `data-jsonld="page"` block
  (`AboutPage` + `Organization` + founder `Person` + `BreadcrumbList` on About; `WebPage` + breadcrumb on the others);
- the whole article inside `#seo-static`, a full-screen layer above the still-empty `#root`, drawn by the
  same `SitePageView` React uses (`react-dom/server`), so the two cannot drift apart;
- the stylesheet inlined (`legal.css`, plain CSS), and `/seo-static.js`.

When the app has painted the real page, `SitePageRoute` removes the layer (`removeSeoStatic` in
`bootSplash.ts`); `usePageTitle` removes it if the app goes elsewhere; `socialMain.tsx` removes it 4 s after
the first render whatever happens. If the app never starts, the article stays — readable text is the right fallback.

The static article is Portuguese (`<html lang="pt">`, like `index.html`). A visitor whose language is another
of the others would see Portuguese flash first, so `public/seo-static.js` hides the layer for them before the
first paint, with the app's own rule (stored `language`, else the first browser language the app offers, else
English). A test runs the script against `resolveInitialLanguage()`.

Every replacement in `staticPages.ts` must match `index.html` **exactly once**; if `index.html` is edited so one
stops matching, the build fails instead of shipping a page with the wrong head.

Inside the app, `usePageTitle` (App.tsx) applies the same head with `applyHeadSeo` — in the member's language —
and puts the home head back (`HOME_HEAD`, which a test keeps equal to `index.html`) when they leave.

## Changing the text

1. Edit every language of the page (`pt` `en` `fr` `es` `sw`). `content.test.ts` fails if the sections, block types or list sizes differ
   between languages, if an inline mark is malformed or links somewhere not on the allow-list, if a title or
   description is too long, or if a page stops being the length of a real policy / article.
2. Move the date in `src/content/legal/dates.ts`. It is the "Last updated" line, the JSON-LD `dateModified` and the
   sitemap `<lastmod>` — keep it honest: a date that moves without a change teaches Google to ignore it.
3. Company details, governing law and the contact mailboxes are in `entity.ts`. `LEGAL_ENTITY` is `null` on purpose:
   a Terms page that names a company, an address or a country must name the real one. Fill it in and the Terms use it.
4. Claims are checked against the code (`content.test.ts`, "honest claims"): no outside job board, no deletion
   button that does not exist, retention periods the database enforces (90 / 120 / 45 days), "HIMMIH does not
   process payment for consultations". Change the product and the text together.

To add a page: a new `SiteSlug` in `types.ts`, the content in every language, an entry in `index.ts`
(`SITE_PAGES`, `SITE_PATHS`), a route in `App.tsx` and in `isPublicRoute`, a row in the sitemap
(`functions/sitemap.xml.ts`), and a one-line page file using `SitePageRoute`. The tests cover the rest.

## After a deploy — check

```sh
curl -s https://immitrip.com/about | grep -E '<title>|rel="canonical"|og:url|"@type":"AboutPage"'
curl -s https://immitrip.com/terms | grep -E 'rel="canonical"'          # …/terms, not …/
curl -s https://immitrip.com/sitemap.xml | grep -A2 '/about'            # has <lastmod>
curl -sI https://immitrip.com/about.html                                 # redirects to /about
```

In Google Search Console: URL inspection → *Test live URL* on `/about` (canonical should be `/about`, "Page is
indexable"), then *Request indexing*; submit `https://immitrip.com/sitemap.xml` if it is not already. The Rich
Results Test accepts `https://immitrip.com/about` (breadcrumb and organization are detected).

## Known limits and next steps

- **One URL, five languages.** Google renders with an English locale, so it indexes the English text of `/about`,
  while the first response is Portuguese. The fix is a URL per language (`/en/about`, `/fr/about`, `/es/about`)
  (and `/sw/about`) with `hreflang` — a routing change, not done here.
- **Other public routes** (`/jobs/:id`, `/specialists/:id`, `/accommodations/:id`, `/eventos/:id`, blog) still serve the
  home canonical in the first response. The same approach (a head per route, from the data) would fix them.
- **`WebSite.potentialAction` (sitelinks search box)** in `index.html` points at `/search?q=`, which needs a
  session, and Google retired the sitelinks search box in 2024. Harmless; could be removed.
- **Zoom.** `index.html`'s viewport meta has `maximum-scale=1, user-scalable=no`, which blocks pinch-zoom on some
  phones (WCAG 1.4.4). The Accessibility statement lists it as a known limitation; remove the attributes (and
  check inputs are ≥ 16 px so iOS does not auto-zoom) and delete that bullet.
- **Mailboxes.** The four addresses are on `immigration7.com` (as the old pages had), not `immitrip.com`. Confirm
  each one exists and is read.
- **Legal review.** The Terms and Privacy texts describe what the product does today. A lawyer should read them
  before they are relied on; the governing law and the entity are not named until `LEGAL_ENTITY` is filled in.
- **Founder photo.** The photo the old About page showed (`public/regenerated_image_1777540534883.png` and
  `…600373.png`, JPEG data with a GPS location in its EXIF) had been public. Both files now hold the clean copy
  (same URLs, no metadata) and the About page uses `public/people/david-cumbo.jpg`; the two old names are
  unreferenced and can be deleted. The originals are still in git history, and anyone who downloaded them
  while they were public has the location. `content.test.ts` fails if any JPEG in `public/` carries a GPS block.
