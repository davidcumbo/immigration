/**
 * Bot defense for the dynamic surface (/api/*, /media/*, /private/*, /shorts-media/*).
 *
 * WHY HERE: the Pages Functions in functions/ are thin proxies — every dynamic request already
 * arrives at this Worker over the Service Binding, so one check here covers all four entry points
 * without touching public/_routes.json (which deliberately keeps static assets OUT of Functions,
 * and must stay that way for performance and cost).
 *
 * WHAT THIS LAYER IS AND IS NOT:
 *   - It stops bots that identify themselves honestly. That is the overwhelming majority of
 *     scraping traffic: Ahrefs, Semrush, GPTBot, Bytespider and friends all announce who they are.
 *   - It does NOT stop a scraper that lies about its User-Agent. Nothing at this layer can:
 *     verifying a crawler needs reverse-DNS, which only Cloudflare's edge can do (`cf.client.bot`).
 *     That is the job of the WAF rules in scripts/cloudflare-bot-defense.mjs, and of the existing
 *     per-IP Durable Object limiter. This is one layer of several, not the whole answer.
 *
 * TWO NON-NEGOTIABLE SAFETY RULES, both enforced by the order of the checks below:
 *   1. Search engines are ALWAYS let through — the allow list is consulted first, so no future
 *      addition to the deny lists can ever accidentally deindex the site.
 *   2. The payment webhook is ALWAYS let through. It is a legitimate non-browser client, and its
 *      authenticity is already proven by the HMAC check in worker/billing/payments/webhook.ts.
 *
 * Cost: one regex test per dynamic request, on patterns compiled once per isolate. Nothing is
 * awaited, nothing is fetched, and static assets never reach this code at all.
 */

/**
 * Crawlers that must never be blocked, whatever else changes: search engines (indexing) and the
 * link-preview fetchers that render shared links on social apps.
 *
 * NOTE these are matched before any deny list, so a UA claiming to be Googlebot bypasses the deny
 * lists. That is a deliberate trade: the cost of wrongly blocking Google is an SEO outage, the
 * cost of letting a liar through is that it falls to the WAF/rate-limit layers instead.
 */
const ALLOWED_CRAWLERS =
  /(?:Googlebot|Google-InspectionTool|Google-Site-Verification|Storebot-Google|GoogleOther|AdsBot-Google|Mediapartners-Google|APIs-Google|FeedFetcher-Google|Google-Read-Aloud|Chrome-Lighthouse|bingbot|BingPreview|adidxbot|DuckDuckBot|DuckDuckGo|Applebot|YandexBot|Baiduspider|Slurp|SeznamBot|Qwantify|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|TelegramBot|WhatsApp|Discordbot|Pinterest|redditbot|SkypeUriPreview|vkShare|Embedly|Iframely)/i;

/**
 * Commercial scrapers: SEO/backlink crawlers, data brokers and AI training harvesters. None of
 * them send users to the platform; they only consume database reads and Worker CPU.
 */
const SCRAPERS =
  /(?:AhrefsBot|SemrushBot|MJ12bot|DotBot\b|BLEXBot|DataForSeo|SeoKicks|SEOkicks|serpstat|MegaIndex|spbot|ZoominfoBot|Barkrowler|PetalBot|Bytespider|YisouSpider|Sogou|Sitebulb|Screaming\s?Frog|Cocolyze|magpie-crawler|Diffbot|TurnitinBot|VelenPublicWebCrawler|trendictionbot|LinkpadBot|Awario|SurdotlyBot|Riddler|netEstate|WebMeUp|LinkdexBot|Mediatoolkitbot|SEOlyzer|SiteAuditBot|Seekport|ADmantX|proximic|CheckMarkNetwork)/i;

/**
 * TEMPORARY — allowed while the platform is still being built, at the owner's request
 * (2026-09-05), so their own tooling and assistants can read the live site without being turned
 * away. These names ALSO appear in AI_HARVESTERS below; this check runs first and wins.
 *
 * TO RE-BLOCK: delete this constant and its one line in classifyUserAgent(). Nothing else needs
 * to change — the names are still in the harvester list, so they start being blocked again.
 * Keep in step with DEV_ALLOWED in scripts/cloudflare-bot-defense.mjs and public/robots.txt.
 */
const DEV_ALLOWED_ASSISTANTS =
  /(?:GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-User|Claude-Web|Claude-SearchBot|anthropic-ai)/i;

/** AI training / answer-engine harvesters. Kept separate so this policy can be relaxed alone. */
const AI_HARVESTERS =
  /(?:GPTBot|ChatGPT-User|OAI-SearchBot|CCBot|ClaudeBot|Claude-Web|anthropic-ai|PerplexityBot|Perplexity-User|Amazonbot|Omgili|omgilibot|cohere-ai|YouBot|Meta-ExternalAgent|Meta-ExternalFetcher|FacebookBot|ImagesiftBot|Timpibot|Webzio|Kangaroo\s?Bot|AI2Bot|Ai2Bot|Scrapy)/i;

/**
 * Penetration-testing and vulnerability-scanning tooling. A request announcing one of these
 * against a production site is hostile by definition — there is no benign case.
 */
const ATTACK_TOOLS =
  /(?:sqlmap|nikto|nmap|Nmap\s?Scripting\s?Engine|masscan|zgrab|ZmEu|Havij|acunetix|Nessus|OpenVAS|Netsparker|Qualys|arachni|w3af|skipfish|commix|XSStrike|dalfox|WPScan|dirbuster|gobuster|feroxbuster|ffuf|wfuzz|nuclei|Hydra|BurpSuite|Burp\s?Collaborator|Xenu|WebInspect|Grabber|Vega\/|jaeles|httprobe|Mozlila|zmap|l9explore|CensysInspect|InternetMeasurement)/i;

/** Paths that must reach their handler no matter who is calling. */
function isExemptPath(pathname: string): boolean {
  // The payment processor delivers over a plain HTTPS POST with a non-browser UA; the handler
  // verifies the HMAC signature before doing any work, so authenticity does not depend on this layer.
  if (pathname === "/api/credits/webhook") return true;
  // The database's change events arrive from pg_net (User-Agent himmih-db-events/1), signed
  // with a shared secret the route verifies before anything else (worker/events/dbEvents.ts).
  if (pathname === "/api/internal/db-event") return true;
  // AI runtime (container) → edge model / tool proxies; Bearer shared secret on the route.
  if (pathname === "/api/internal/panfilo/tools" || pathname === "/api/internal/panfilo/assistant-chat") return true;
  // ACME challenges, security.txt, app-association files — infrastructure, never a browser.
  if (pathname.startsWith("/.well-known/")) return true;
  return false;
}

export type BotVerdict = "allow" | "scraper" | "ai" | "tool";

/** Pure classifier, exported for tests. Order matters: allow list wins over every deny list. */
export function classifyUserAgent(ua: string | null): BotVerdict {
  if (!ua) return "allow"; // Blocking empty UAs outright is too blunt here — the WAF challenges them.
  if (ALLOWED_CRAWLERS.test(ua)) return "allow";
  if (DEV_ALLOWED_ASSISTANTS.test(ua)) return "allow"; // temporary — see the constant
  if (ATTACK_TOOLS.test(ua)) return "tool";
  if (SCRAPERS.test(ua)) return "scraper";
  if (AI_HARVESTERS.test(ua)) return "ai";
  return "allow";
}

/**
 * Returns a 403 for traffic that should not reach the handlers, or null to continue.
 *
 * Deliberately fail-safe in the "let it through" direction: anything unrecognised continues, so
 * this can never become an outage for real users. It is called at the very top of the Worker's
 * fetch handler.
 */
export function botDefenseResponse(request: Request, pathname: string): Response | null {
  if (isExemptPath(pathname)) return null;

  const verdict = classifyUserAgent(request.headers.get("User-Agent"));
  if (verdict === "allow") return null;

  // One generic body for every verdict: a scanner learns nothing about which rule caught it.
  // no-store keeps this out of any cache, so a blocked UA can never poison a shared entry.
  return new Response(
    JSON.stringify({ error: "Automated access to this endpoint is not permitted." }),
    {
      status: 403,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        // Tells well-behaved crawlers to stop retrying rather than hammering the 403.
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
