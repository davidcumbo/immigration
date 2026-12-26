/**
 * immigration-ads — HIMMIH Ads only.
 *
 *   ads.immitrip.com/api/ads/*   Ads Manager backend (cookie session, CSRF-protected)
 *   immitrip.com/api/ads/sso/start   the one Ads route on the social host
 *
 * Ownership split, Phase 1 (ADR 0002): this Worker OWNS the Ads routes. The route
 * code lives in worker/ads/ (handleAdsRequest) and is imported here (shared, single
 * source of truth — not copied). Nothing about the routes changes: same host
 * isolation (worker/ads/hosts.ts — the host comes only from request.url, which the
 * Pages proxy preserves across the service binding), same cookie session, same
 * CSRF, same per-category rate limits, same RPC allowlist (~60 functions, called
 * WITH THE USER'S OWN Ads access token), same card-payment hand-off
 * (worker/billing/payments/ads.ts) and bank-transfer evidence
 * (worker/transferEvidence.ts, shared with immitrip.com and HIMMIH Business).
 *
 * What this Worker does NOT serve (stays in `immigration` for now):
 * - The site conversion pixel / ingest / report / inventory-preview calls
 *   (ads_record_site_conversion, ads_ingest_events_v2, ads_report_unit,
 *   ads_inventory_preview): `immigration` calls adsServiceRpc itself for those,
 *   from its own routes — they are not /api/ads/* routes and never reach here.
 * - The payment sweep cron (worker/billing/payments/sweeper.ts, 3-59/5 in
 *   worker/index.ts scheduled()): it still runs in `immigration` in Phase 1 and
 *   settles Ads payments too. Moving it is a Phase 2 cutover item.
 * - Everything else under /api/* — the Pages proxy only sends /api/ads/* here
 *   (and only when the ADS_OWNER gate is on); anything else that arrives is
 *   answered 404, never proxied on.
 *
 * Auth: local ES256 verification only (worker-feed/auth.ts — the production
 * AUTH_REMOTE_CHECK=local mode), plus the remote confirmation for money routes:
 * the card-payment seam gets getUserIdFresh (worker/sharedWorkerDeps.ts), which
 * reproduces the monolith's getUserIdFresh semantics (local verify + denylist +
 * 60 s per-isolate cache + GET /auth/v1/user). The service-role key IS present
 * in this Worker (SUPABASE_SERVICE_ROLE_KEY) because adsServiceRpc needs it for
 * ads_sso_redeem and ads_register_media_asset / ads_register_video_asset — the
 * same calls the monolith already made with it. It is never handed to the
 * browser and never used for a user RPC.
 *
 * A 404 here is passed through untouched by the Pages proxy: the route does not
 * exist on this host. A 5xx falls back to `immigration` (which still serves the
 * same routes until the cutover). Do NOT turn a 404 into a 200 or a redirect.
 */

import { handleAdsRequest, type AdsDeps, type AdsEnv } from '../worker/ads/api';
import { getBearerToken, getFeedUserId } from '../worker-feed/auth';
import {
  allowRateLimit,
  buildPaymentsDeps,
  json,
  readBoundedBody,
  readBoundedJson,
  SECURITY_HEADERS,
  type SharedWorkerEnv,
} from '../worker/sharedWorkerDeps';

/**
 * AdsEnv (worker/ads/api.ts) declares CACHE_KV as KvLike (the payments' narrow
 * structural type); the auth helpers need a real KVNamespace. The intersection
 * requires both — the runtime binding is a KVNamespace, which satisfies KvLike —
 * so no cast is needed at either call site.
 */
export type AdsWorkerEnv = AdsEnv & SharedWorkerEnv;

function adsDeps(env: AdsWorkerEnv, ctx: ExecutionContext): AdsDeps {
  return {
    securityHeaders: SECURITY_HEADERS,
    getUserId: (token) => getFeedUserId(token, env),
    getBearerToken,
    allowRateLimit: (key, kind, windowSeconds, max, cost) => allowRateLimit(key, kind, windowSeconds, max, env, cost),
    readBoundedJson: (request, maxBytes) => readBoundedJson(request, maxBytes),
    readBoundedBody,
    // The Ads card deposit runs on the same payments module as the main app.
    payments: buildPaymentsDeps(env, ctx),
  };
}

export default {
  async fetch(request: Request, env: AdsWorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const response = await handleAdsRequest(request, url, env, adsDeps(env, ctx));
    if (response) return response;
    return json({ error: 'Not found.' }, 404);
  },
};
