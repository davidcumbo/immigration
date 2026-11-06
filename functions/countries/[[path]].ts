/**
 * GET /countries/<code> — one country, as a page a search engine can read. (Named [[path]] like the
 * project's other Functions: public/_routes.json routes /countries/* here and scripts/route-audit.mjs
 * ties the two together; the handler itself accepts exactly one segment.)
 *
 * The app is a single-page app: every path used to answer with the same index.html, and the
 * countries were also behind the login gate, so none of the 244 country pages could be indexed. This
 * Function answers /countries/<code> with the built index.html turned into that country's page — its
 * own title, description, canonical, share card, schema.org Country and the page's whole text
 * (src/lib/countryPage.ts). The visitor gets the same app: the text is a layer over the empty #root
 * until the app has painted the country itself.
 *
 * NO UPSTREAM. Everything on a country page is static data shipped with this bundle (the ISO list, the
 * facts, the practical guides), so this Function calls no Worker and no database, holds no credential
 * and has nothing to fail but index.html itself. The only thing it reads from the request is the code
 * in the path, which is looked up in the ISO list: a code that is not in it is a 404, never rendered.
 *
 * It never makes the page worse than the app alone:
 *   - an unknown or malformed code is a real 404 (the app still draws its own "not found");
 *   - index.html changing so the page can no longer be built serves the plain app, marked noindex so
 *     a bad moment is not indexed as "this country is the home page";
 *   - /countries/PT is moved (301) to /countries/pt: one country, one address.
 *
 * The response keeps index.html's own headers (CSP, HSTS, cache policy): a Function's response does
 * not pass through public/_headers, the asset's does. Not cached beyond index.html's own policy —
 * the page embeds that deploy's hashed bundles.
 */
import { countryPagePath } from "../../src/lib/countryPaths";
import { isCountryPageCode, renderCountryPage } from "../../src/lib/countryPage";

// Typed structurally, not with @cloudflare/workers-types: the app's tsc reaches this file through its
// test, and only needs to know what the binding and the context look like.
interface Fetcher { fetch(request: Request): Promise<Response> }

interface Env {
  /** The deployment's static assets: index.html is read from here. */
  ASSETS: Fetcher;
}

interface Context {
  request: Request;
  env: Env;
  params: Record<string, string | string[] | undefined>;
}

// Countries are the main site's. ads.immitrip.com and business.immitrip.com are separate products that
// share this Pages project: their entry rules exclude /countries/ (the Function routes are excluded from
// every host rewrite, scripts/ads-entry-rewrite.test.mjs), so a request for it reaches here — and must
// not be answered with the social app's page. Any host that is not the site's own gets a plain 404.
const COUNTRY_HOSTS = new Set(["immitrip.com", "www.immitrip.com", "immi7.pages.dev", "localhost", "127.0.0.1"]);

function servesCountries(hostname: string): boolean {
  return COUNTRY_HOSTS.has(hostname) || hostname.endsWith(".immi7.pages.dev");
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

  const { origin, hostname, search } = new URL(request.url);
  if (!servesCountries(hostname)) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
  }
  const shell = await env.ASSETS.fetch(new Request(`${origin}/`, { method: "GET" }));
  if (!shell.ok) return shell;
  const indexHtml = await shell.text();

  const segments = Array.isArray(params.path) ? params.path : params.path === undefined ? [] : [params.path];
  // "/countries/" itself is the app's (login-gated) list: not this Function's page.
  if (segments.length === 0) return respond(request, shell, indexHtml, 200);
  let code = "";
  try { code = decodeURIComponent(segments.length === 1 ? segments[0] : ""); } catch { code = ""; }
  if (!isCountryPageCode(code)) {
    return respond(request, shell, indexHtml, 404, { "X-Robots-Tag": "noindex" });
  }
  // One country, one address: the code in lower case. The query (?tab=comunidade) is the app's and goes along.
  if (code !== code.toLowerCase()) {
    return new Response(null, { status: 301, headers: { Location: `${origin}${countryPagePath(code)}${search}`, "Cache-Control": "public, max-age=3600" } });
  }

  try {
    return respond(request, shell, renderCountryPage(indexHtml, code), 200);
  } catch {
    return respond(request, shell, indexHtml, 200, { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" });
  }
}
