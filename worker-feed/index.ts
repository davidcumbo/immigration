/**
 * immigration-feed — read-only Home + Shorts viral feed.
 *
 *   GET /api/home/page    → handleHomePage (worker/feed/api.ts)
 *   GET /api/shorts/viral → handleShortsViral (worker/shortsFeed.ts)
 *
 * Ownership split, Phase 1 (ADR 0001): this Worker OWNS the two read routes.
 * The route code lives in worker/feed/ and worker/shortsFeed.ts and is imported
 * here (shared, single source of truth — not copied). The only files physically
 * moved here are the two pure modules worker-feed/ranker.ts and
 * worker-feed/edgeCache.ts; worker/feed/ranker.ts and worker/feed/edgeCache.ts
 * stay as re-export shims.
 *
 * What this Worker does NOT serve (stays in `immigration` for now):
 * - GET /api/feed/page (legacy shared page — handleFeedPage is inline in
 *   worker/index.ts and needs allowSharedRead / stripBlockedFromFeedPage first).
 * - Everything else under /api/* — the Pages proxy only sends the two routes
 *   above here; anything else that arrives is answered 404, never proxied on.
 *
 * Auth: local ES256 verification only (./auth.ts — the production
 * AUTH_REMOTE_CHECK=local mode). No service-role key in this Worker: every
 * database call is made AS THE USER with their JWT, exactly as the aggregator
 * already does. A 401 here is handled by the client (src/hooks/useHomeFeed.ts):
 * it falls back to /api/feed/page and then to the direct RPC.
 *
 * A 404 AGGREGATOR_OFF / SHORTS_EDGE_OFF is passed through untouched: the
 * client treats it as "aggregator off" and falls back the same way. Do NOT
 * turn it into a 200 or a redirect here.
 */

import { handleHomePage, HOME_PAGE_ROUTE, type HomeApiEnv } from '../worker/feed/api';
import { handleShortsViral, SHORTS_VIRAL_ROUTE } from '../worker/shortsFeed';
import type { AggregatorEnv } from '../worker/feed/aggregator';
import { getBearerToken, getFeedUserId, type FeedAuthEnv } from './auth';

export interface FeedEnv extends HomeApiEnv, AggregatorEnv, FeedAuthEnv {
  HOME_RATE_LIMIT?: RateLimit;
  SHORTS_EDGE?: string;
  SHORTS_EDGE_PERCENT?: string;
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Resource-Policy': 'same-site',
      ...extra,
    },
  });
}

export default {
  async fetch(request: Request, env: FeedEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === HOME_PAGE_ROUTE && request.method === 'GET') {
      return handleHomePage(request, env, {
        getBearerToken,
        getUserId: (token: string | null) => getFeedUserId(token, env),
        json,
        waitUntil: (promise: Promise<unknown>) => ctx.waitUntil(promise),
      });
    }

    if (pathname === SHORTS_VIRAL_ROUTE && request.method === 'GET') {
      return handleShortsViral(request, env, {
        getBearerToken,
        getUserId: (token: string) => getFeedUserId(token, env),
        json,
      });
    }

    return json({ error: 'Not found.' }, 404);
  },
};
