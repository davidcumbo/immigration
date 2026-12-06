/**
 * Dynamic sitemap.xml — ONLY the platform's strategic SEO/legal surface: the home landing
 * view, the legal/institutional pages, and individual public listings (specialists,
 * accommodations, blog articles, jobs, events) and the 244 country pages. This is not the whole
 * site's URL list; it is deliberately narrower than that.
 *
 * NARROWED 2026-08-27 alongside `isPublicRoute` in src/App.tsx. The list/search pages
 * (/specialists, /jobs, /accommodations, /blog, /market, /turismo, /community, /countries,
 * /education, /services, /statistics, /process, /register-business) and the main feed all now
 * require a session — so pointing a crawler at them would mean Google's crawl budget goes on
 * URLs that redirect to a login screen, which is worse than not listing them at all. Auth
 * pages (/auth, /reset-password) are reachable without a session but are functional, not
 * content, and were never meant to be indexed — dropped from here on purpose, kept public in
 * `isPublicRoute` regardless.
 *
 * DATA PATH
 *   Search engine → /sitemap.xml → this Pages Function → Service Binding → Worker
 *                 → GET /api/public/sitemap-data → public_sitemap_data() → Postgres
 *
 * This used to read PostgREST directly with the anon key. Migration 20260827104755 revoked all
 * anonymous access to the public schema, which silently reduced this file to the static route
 * list — the listings simply stopped being indexed, with no error anywhere. It now goes through
 * the Worker instead, for three reasons beyond just working again:
 *
 *   - The Worker's Redis cache (and the edge cache in front of it) absorbs crawler traffic, so
 *     repeated hits do not re-query five tables. This function is called by bots far more
 *     often than by people.
 *   - The public-visibility filter (active / published / not deactivated / upcoming) lives in
 *     one audited SECURITY DEFINER function rather than in query-string filters spread across
 *     this file.
 *   - This project holds no database credentials at all now. It forwards over an internal
 *     binding, so the anon key no longer needs to exist here.
 *
 * The Worker returns identifiers and timestamps only — never titles, owners or status values.
 */
import { PAGE_UPDATED } from "../src/content/legal/dates";
import { COUNTRY_PAGE_CODES, countryPagePath } from "../src/lib/countryPaths";

/** Keep in step with CREATOR_EDUCATION_UPDATED in src/lib/creatorEducationSeo.ts. */
const CREATOR_EDUCATION_UPDATED = "2026-12-06";
/** Keep in step with BUSINESS_EDUCATION_UPDATED / ADS_EDUCATION_UPDATED in src/guide/education/. */
const BUSINESS_EDUCATION_UPDATED = "2026-12-06";
const ADS_EDUCATION_UPDATED = "2026-12-06";

interface Env {
  /** Service binding to the backend Worker (see wrangler.jsonc). */
  API: Fetcher;
}

const SITE_URL = "https://immitrip.com";

// lastmod of the institutional pages is the date their text last changed (src/content/legal/dates.ts):
// a date that moves only when the page does is one Google can trust; the home page has none.
const STATIC_ROUTES: { path: string; changefreq: string; priority: string; lastmod?: string }[] = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/about", changefreq: "monthly", priority: "0.6", lastmod: PAGE_UPDATED.about },
  { path: "/platform", changefreq: "weekly", priority: "0.8", lastmod: PAGE_UPDATED.platform },
  { path: "/investors", changefreq: "monthly", priority: "0.6", lastmod: PAGE_UPDATED.investors },
  { path: "/terms", changefreq: "yearly", priority: "0.3", lastmod: PAGE_UPDATED.terms },
  { path: "/privacy", changefreq: "yearly", priority: "0.3", lastmod: PAGE_UPDATED.privacy },
  { path: "/cookies", changefreq: "yearly", priority: "0.3", lastmod: PAGE_UPDATED.cookies },
  { path: "/accessibility", changefreq: "yearly", priority: "0.3", lastmod: PAGE_UPDATED.accessibility },
  { path: "/creator-education", changefreq: "weekly", priority: "0.7", lastmod: CREATOR_EDUCATION_UPDATED },
  { path: "/business-education", changefreq: "weekly", priority: "0.7", lastmod: BUSINESS_EDUCATION_UPDATED },
  { path: "/ads-education", changefreq: "weekly", priority: "0.7", lastmod: ADS_EDUCATION_UPDATED },
];

interface SitemapEntry { id?: string; slug?: string; lastmod?: string | null }
interface SitemapData {
  specialists: SitemapEntry[];
  accommodations: SitemapEntry[];
  blog_posts: SitemapEntry[];
  jobs: SitemapEntry[];
  events: SitemapEntry[];
}

const EMPTY: SitemapData = { specialists: [], accommodations: [], blog_posts: [], jobs: [], events: [] };

/** XML text escape. Slugs and ids are platform-generated, but a sitemap is a public document
 *  and must stay well-formed even if one ever contains an `&`. */
function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function url(loc: string, changefreq: string, priority: string, lastmod?: string | null): string {
  return `  <url>
    <loc>${xmlEscape(loc)}</loc>${lastmod ? `
    <lastmod>${xmlEscape(lastmod.slice(0, 10))}</lastmod>` : ""}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

function asList(value: unknown): SitemapEntry[] {
  return Array.isArray(value) ? (value as SitemapEntry[]) : [];
}

/**
 * Fetches the listing data over the Service Binding.
 *
 * Degrades to the static route list on any failure — a binding error, a Worker error, a
 * malformed body. A sitemap that is smaller than it should be costs some crawl coverage; a
 * sitemap that 500s tells Google the URL is broken, which is worse.
 */
async function fetchSitemapData(env: Env, requestUrl: string): Promise<SitemapData> {
  try {
    const target = new URL("/api/public/sitemap-data", requestUrl);
    const response = await env.API.fetch(new Request(target.toString(), { method: "GET" }));
    if (!response.ok) return EMPTY;
    const body = (await response.json()) as Partial<SitemapData>;
    return {
      specialists: asList(body.specialists),
      accommodations: asList(body.accommodations),
      blog_posts: asList(body.blog_posts),
      jobs: asList(body.jobs),
      events: asList(body.events),
    };
  } catch {
    return EMPTY;
  }
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const data = await fetchSitemapData(env, request.url);

  const entries: string[] = STATIC_ROUTES.map((r) => url(`${SITE_URL}${r.path}`, r.changefreq, r.priority, r.lastmod));

  // A specialist's page is their profile (one profile per person, 2026-10-23): the RPC lists
  // the owners' profile ids, and /specialists/<page id> only redirects there — a crawler is
  // sent to the canonical URL, never to the redirect.
  for (const s of data.specialists) {
    if (s.id) entries.push(url(`${SITE_URL}/profile/${s.id}`, "weekly", "0.7", s.lastmod));
  }
  for (const a of data.accommodations) {
    if (a.id) entries.push(url(`${SITE_URL}/accommodations/${a.id}`, "weekly", "0.6", a.lastmod));
  }
  // Every country of the ISO list has its own page (functions/countries/[[path]].ts), built from static
  // data — so, unlike the listings above, this part never depends on the Worker being up.
  for (const code of COUNTRY_PAGE_CODES) {
    entries.push(url(`${SITE_URL}${countryPagePath(code)}`, "monthly", "0.7"));
  }
  for (const p of data.blog_posts) {
    if (p.slug) entries.push(url(`${SITE_URL}/blog/${encodeURIComponent(p.slug)}`, "monthly", "0.6", p.lastmod));
  }
  for (const j of data.jobs) {
    if (j.id) entries.push(url(`${SITE_URL}/jobs/${j.id}`, "weekly", "0.6", j.lastmod));
  }
  for (const e of data.events) {
    if (e.id) entries.push(url(`${SITE_URL}/eventos/${e.id}`, "weekly", "0.5", e.lastmod));
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</urlset>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Short edge cache. The Worker's Redis layer already absorbs the repeat cost behind
      // this, so this header is about crawler politeness rather than database protection.
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
