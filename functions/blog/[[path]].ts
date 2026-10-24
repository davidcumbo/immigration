/**
 * GET /blog/<slug> — one article, as a page a search engine can read. (Named [[path]] like the
 * project's other Functions: public/_routes.json routes /blog/* here and scripts/route-audit.mjs
 * ties the two together; the handler itself accepts exactly one segment.)
 *
 * The app is a single-page app: every path used to answer with the same index.html, so the
 * sixty articles at /blog?slug=… were one page to Google. This Function answers /blog/<slug> with
 * the built index.html turned into that article's page — its own title, description, canonical,
 * share card, schema.org Article and full text (src/lib/blogPage.ts). The visitor gets the same
 * app: the text is a layer over the empty #root until the app has painted the article itself.
 *
 * DATA PATH (the sitemap's): this Function → Service Binding → Worker → GET /api/public/blog
 * → public_blog_post(), the audited SECURITY DEFINER read that serves only published articles.
 * The Worker's cache absorbs the crawler traffic; this project holds no database credentials.
 *
 * It never makes the page worse than the app alone:
 *   - an unknown or malformed slug is a real 404 (the app still draws its own "not found");
 *   - the Worker failing, or an answer that is not an article, serves the plain app, marked
 *     noindex so a bad moment is not indexed as "this article is the home page";
 *   - index.html changing so the page can no longer be built does the same.
 *
 * The response keeps index.html's own headers (CSP, HSTS, cache policy): a Function's response
 * does not pass through public/_headers, the asset's does. Not cached beyond index.html's own
 * policy — the page embeds that deploy's hashed bundles.
 */
import { BLOG_SLUG_MAX_LENGTH, isBlogSlug, parseBlogArticle, renderBlogArticlePage } from "../../src/lib/blogPage";

// Typed structurally, not with @cloudflare/workers-types: the app's tsc reaches this file through its
// test, and only needs to know what the two bindings and the context look like.
interface Fetcher { fetch(request: Request): Promise<Response> }

interface Env {
  /** Service binding to the backend Worker (see wrangler.jsonc). */
  API: Fetcher;
  /** The deployment's static assets: index.html is read from here. */
  ASSETS: Fetcher;
}

interface Context {
  request: Request;
  env: Env;
  params: Record<string, string | string[] | undefined>;
}

const UPSTREAM_TIMEOUT_MS = 4000;

// Articles are the main site's. ads.immitrip.com and business.immitrip.com are separate products that
// share this Pages project: their entry rules exclude /blog/ (the Function routes are excluded from
// every host rewrite, scripts/ads-entry-rewrite.test.mjs), so a request for it reaches here — and must
// not be answered with the social app's page. Any host that is not the site's own gets a plain 404.
const ARTICLE_HOSTS = new Set(["immitrip.com", "www.immitrip.com", "immi7.pages.dev", "localhost", "127.0.0.1"]);

function servesArticles(hostname: string): boolean {
  return ARTICLE_HOSTS.has(hostname) || hostname.endsWith(".immi7.pages.dev");
}

function respond(request: Request, base: Response, body: string, status: number, extra: Record<string, string> = {}): Response {
  const headers = new Headers(base.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  headers.set("Content-Type", "text/html; charset=utf-8");
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return new Response(request.method === "HEAD" ? null : body, { status, headers });
}

export async function onRequest({ request, env, params }: Context): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const { origin, hostname } = new URL(request.url);
  if (!servesArticles(hostname)) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
  }
  const shell = await env.ASSETS.fetch(new Request(`${origin}/`, { method: "GET" }));
  if (!shell.ok) return shell;
  const indexHtml = await shell.text();

  const segments = Array.isArray(params.path) ? params.path : params.path === undefined ? [] : [params.path];
  // "/blog/" itself is the app's (login-gated) list: not this Function's page.
  if (segments.length === 0) return respond(request, shell, indexHtml, 200);
  let slug = "";
  try { slug = decodeURIComponent(segments.length === 1 ? segments[0] : ""); } catch { slug = ""; }
  if (!isBlogSlug(slug) || slug.length > BLOG_SLUG_MAX_LENGTH) {
    return respond(request, shell, indexHtml, 404, { "X-Robots-Tag": "noindex" });
  }

  const plainApp = () => respond(request, shell, indexHtml, 200, { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" });

  let upstream: Response;
  try {
    upstream = await env.API.fetch(new Request(`${origin}/api/public/blog?slug=${encodeURIComponent(slug)}`, {
      method: "GET",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }));
  } catch {
    return plainApp();
  }
  if (upstream.status === 404) return respond(request, shell, indexHtml, 404, { "X-Robots-Tag": "noindex" });
  if (!upstream.ok) return plainApp();

  const article = parseBlogArticle(await upstream.json().catch(() => null));
  if (!article) return plainApp();

  try {
    return respond(request, shell, renderBlogArticlePage(indexHtml, article), 200);
  } catch {
    return plainApp();
  }
}
