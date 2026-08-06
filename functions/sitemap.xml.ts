/**
 * Dynamic sitemap.xml — combines the platform's fixed marketing/directory pages with
 * live public content (published specialists, accommodations, blog posts, jobs) so
 * Google can discover and index individual listings, not just the section landing
 * pages. Regenerated on every request (Cache-Control below keeps it cheap).
 *
 * Only queries rows that are already publicly readable per RLS (status = 'active' /
 * is_published = true) — same anon key already shipped in the client bundle, no new
 * data exposure.
 */
interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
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

function url(loc: string, changefreq: string, priority: string, lastmod?: string): string {
  return `  <url>
    <loc>${loc}</loc>
    ${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ""}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

async function fetchRows(
  env: Env,
  table: string,
  select: string,
  filter?: { column: string; value: string }
): Promise<any[]> {
  try {
    const params = new URLSearchParams({ select, order: "created_at.desc", limit: "500" });
    if (filter) params.set(filter.column, `eq.${filter.value}`);
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` },
    });
    if (!res.ok) return [];
    return (await res.json()) as any[];
  } catch {
    return [];
  }
}

export const onRequest: PagesFunction<Env> = async ({ env }) => {
  const entries: string[] = STATIC_ROUTES.map((r) => url(`${SITE_URL}${r.path}`, r.changefreq, r.priority));

  const [specialists, accommodations, posts, jobs] = await Promise.all([
    fetchRows(env, "business_profiles", "id,updated_at", { column: "status", value: "active" }),
    fetchRows(env, "accommodations", "id,created_at", { column: "status", value: "active" }),
    fetchRows(env, "blog_posts", "slug,created_at", { column: "is_published", value: "true" }),
    fetchRows(env, "jobs", "id,created_at"),
  ]);

  for (const s of specialists) entries.push(url(`${SITE_URL}/specialists/${s.id}`, "weekly", "0.7", s.updated_at));
  for (const a of accommodations) entries.push(url(`${SITE_URL}/accommodations/${a.id}`, "weekly", "0.6", a.created_at));
  for (const p of posts) entries.push(url(`${SITE_URL}/blog?slug=${p.slug}`, "monthly", "0.6", p.created_at));
  for (const j of jobs) entries.push(url(`${SITE_URL}/jobs/${j.id}`, "weekly", "0.6", j.created_at));

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</urlset>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Short edge cache: fresh enough for new listings to appear quickly, cheap enough
      // to not hit Supabase on every crawler hit.
      "Cache-Control": "public, max-age=3600",
    },
  });
};
