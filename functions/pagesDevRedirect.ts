/**
 * The platform answers on its own hosts only.
 *
 * Every Pages deployment also exists on a *.pages.dev address: the project's bare name and one
 * host per build and per preview branch. Those addresses sit outside the immitrip.com zone, so
 * nothing the zone enforces (the managed WAF, bot defence, the country block, the SSO rate limit)
 * stands in front of them, and the Functions on them forward to the same production API.
 * A request on any of those hosts is sent to the canonical site with its path and query kept, so
 * the absolute https://immi7.pages.dev/media/… links written into old content keep resolving.
 */
export const CANONICAL_ORIGIN = 'https://immitrip.com';

export function isPagesDevHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'pages.dev' || host.endsWith('.pages.dev');
}

/** The redirect for a request on a *.pages.dev host, or null when the request is on a platform host. */
export function pagesDevRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (!isPagesDevHost(url.hostname)) return null;
  const target = `${CANONICAL_ORIGIN}${url.pathname}${url.search}`;
  return new Response(null, {
    status: 301,
    headers: {
      Location: target,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
