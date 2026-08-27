/**
 * Dynamic sitemap.xml — the platform's fixed marketing/directory pages plus live public
 * listings (active specialists, active accommodations, published blog posts, jobs), so Google
 * can discover individual listings rather than only section landing pages.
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
 *   - The Worker's Redis cache absorbs crawler traffic, so repeated hits do not re-query four
 *     tables. This function is called by bots far more often than by people.
 *   - The public-visibility filter (active / published / not deactivated) lives in one audited
 *     SECURITY DEFINER function rather than in query-string filters spread across this file.
 *   - This project holds no database credentials at all now. It forwards over an internal
 *     binding, so the anon key no longer needs to exist here.
 *
 * The Worker returns identifiers and timestamps only — never titles, owners or status values.
 */
interface Env {
  /** Service binding to the backend Worker (see wrangler.jsonc). */
  API: Fetcher;
}

const SITE_URL = "https://immitrip.com";

const STATIC_ROUTES: { path: string; changefreq: string; priority: string }[] = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/specialists", changefreq: "daily", priority: "0.9" },
  { path: "/services", changefreq: "daily", priority: "0.8" },
  { path: "/accommodations", changefreq: "daily", priority: "0.8" },
  { path: "/jobs", changefreq: "daily", priority: "0.8" },
  { path: "/blog", changefreq: "daily", priority: "0.8" },
  { path: "/market", changefreq: "daily", priority: "0.7" },
  { path: "/education", changefreq: "weekly", priority: "0.7" },
  { path: "/countries", changefreq: "weekly", priority: "0.7" },
  { path: "/statistics", changefreq: "weekly", priority: "0.6" },
  { path: "/process", changefreq: "monthly", priority: "0.7" },
  { path: "/turismo", changefreq: "weekly", priority: "0.6" },
  { path: "/community-groups", changefreq: "weekly", priority: "0.6" },
  { path: "/community", changefreq: "weekly", priority: "0.6" },
  { path: "/relationships", changefreq: "weekly", priority: "0.5" },
  { path: "/register-business", changefreq: "monthly", priority: "0.5" },
  { path: "/auth", changefreq: "monthly", priority: "0.5" },
  { path: "/about", changefreq: "monthly", priority: "0.6" },
  { path: "/terms", changefreq: "yearly", priority: "0.3" },
  { path: "/privacy", changefreq: "yearly", priority: "0.3" },
  { path: "/cookies", changefreq: "yearly", priority: "0.3" },
  { path: "/accessibility", changefreq: "yearly", priority: "0.3" },
];

interface SitemapEntry { id?: string; slug?: string; lastmod?: string | null }
interface SitemapData {
  specialists: SitemapEntry[];
  accommodations: SitemapEntry[];
  blog_posts: SitemapEntry[];
  jobs: SitemapEntry[];
}

const EMPTY: SitemapData = { specialists: [], accommodations: [], blog_posts: [], jobs: [] };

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
    };
  } catch {
    return EMPTY;
  }
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const data = await fetchSitemapData(env, request.url);

  const entries: string[] = STATIC_ROUTES.map((r) => url(`${SITE_URL}${r.path}`, r.changefreq, r.priority));

  for (const s of data.specialists) {
    if (s.id) entries.push(url(`${SITE_URL}/specialists/${s.id}`, "weekly", "0.7", s.lastmod));
  }
  for (const a of data.accommodations) {
    if (a.id) entries.push(url(`${SITE_URL}/accommodations/${a.id}`, "weekly", "0.6", a.lastmod));
  }
  for (const p of data.blog_posts) {
    if (p.slug) entries.push(url(`${SITE_URL}/blog?slug=${encodeURIComponent(p.slug)}`, "monthly", "0.6", p.lastmod));
  }
  for (const j of data.jobs) {
    if (j.id) entries.push(url(`${SITE_URL}/jobs/${j.id}`, "weekly", "0.6", j.lastmod));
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
