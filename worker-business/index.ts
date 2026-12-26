/**
 * immigration-business — HIMMIH Business only.
 *
 *   business.immitrip.com/api/biz/*   Business backend (cookie session, CSRF-protected)
 *   immitrip.com/api/biz/sso/start    the one Business route on the social host
 *
 * Ownership split, Phase 1 (ADR 0002): this Worker OWNS the Business routes. The
 * route code lives in worker/business/ (handleBusinessRequest) and is imported
 * here (shared, single source of truth — not copied). Nothing about the routes
 * changes: same host isolation (worker/ads/hosts.ts — the host comes only from
 * request.url, which the Pages proxy preserves across the service binding), same
 * cookie session, same CSRF, same per-category rate limits, same RPC allowlist
 * (~140 functions, called WITH THE USER'S OWN Business access token), same
 * card-payment hand-off (worker/billing/payments/business.ts) and bank-transfer
 * evidence (worker/transferEvidence.ts, shared with immitrip.com and HIMMIH Ads).
 *
 * Business is NOT just an advertiser panel: this Worker also owns product sales
 * (business_market_* listings/orders), job creation (business_talent_*),
 * travel-case tracking — legal and work cases (business_relocation_* cases/tasks/
 * notes) — partners, plans and the Panfilo desk. The prefix is /api/biz/, not
 * /api/business/: HIMMIH (social) already serves /api/business/suggestions for
 * public business pages, and that route must keep working in `immigration`.
 *
 * Panfilo.ai for business is OFF in Phase 1 (deps.panfilo is undefined — the
 * gateway was designed for this: worker/business/api.ts panfiloDeps() answers
 * 503 "Panfilo.ai is not available right now."). The Pages proxy routes
 * /api/biz/panfilo/* to `immigration` instead, so Business Panfilo keeps working
 * from the monolith while the split is being proven. Moving it means moving the
 * journey model chain (worker/ai/turn.ts), the AI_ASSISTANT Durable Object, the
 * Panfilo queues and the CASE_SESSION Durable Object — a Phase 2 cutover item
 * (ADR 0002 §6). CASE_SESSION is already bound here (cross-script, to
 * `immigration`) so that move needs no wrangler change.
 *
 * What this Worker does NOT serve (stays in `immigration` for now):
 * - /api/biz/panfilo/* (see above) and /api/business/suggestions (social route).
 * - The payment sweep cron (worker/billing/payments/sweeper.ts, 3-59/5 in
 *   worker/index.ts scheduled()): it still runs in `immigration` in Phase 1 and
 *   settles Business payments too. Moving it is a Phase 2 cutover item.
 * - Everything else under /api/* — the Pages proxy only sends /api/biz/* here
 *   (and only when the BUSINESS_OWNER gate is on); anything else that arrives
 *   is answered 404, never proxied on.
 *
 * Auth: same as immigration-ads — local ES256 verification only
 * (worker-feed/auth.ts, the production AUTH_REMOTE_CHECK=local mode), plus the
 * remote confirmation for money routes via getUserIdFresh
 * (worker/sharedWorkerDeps.ts). The service-role key IS present in this Worker
 * (SUPABASE_SERVICE_ROLE_KEY) because businessServiceRpc needs it for
 * platform_sso_redeem and ads_register_media_asset — the same calls the
 * monolith already made with it. It is never handed to the browser and never
 * used for a user RPC.
 *
 * A 404 here is passed through untouched by the Pages proxy: the route does not
 * exist on this host. A 5xx falls back to `immigration` (which still serves the
 * same routes until the cutover). Do NOT turn a 404 into a 200 or a redirect.
 */

import { handleBusinessRequest, type BusinessDeps, type BusinessEnv } from '../worker/business/api';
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
 * BusinessEnv (worker/business/api.ts) declares CACHE_KV as KvLike (the payments'
 * narrow structural type); the auth helpers need a real KVNamespace. The
 * intersection requires both — the runtime binding is a KVNamespace, which
 * satisfies KvLike — so no cast is needed at either call site.
 */
export type BusinessWorkerEnv = BusinessEnv & SharedWorkerEnv;

function businessDeps(env: BusinessWorkerEnv, ctx: ExecutionContext): BusinessDeps {
  return {
    securityHeaders: SECURITY_HEADERS,
    getUserId: (token) => getFeedUserId(token, env),
    getBearerToken,
    allowRateLimit: (key, kind, windowSeconds, max, cost) => allowRateLimit(key, kind, windowSeconds, max, env, cost),
    readBoundedJson: (request, maxBytes) => readBoundedJson(request, maxBytes),
    readBoundedBody,
    // Panfilo.ai for business: absent in Phase 1 — its routes answer 503 here,
    // and the Pages proxy keeps them on `immigration` (ADR 0002 §6).
    panfilo: undefined,
    // The Business plans and credits run on the same payments module as the main app.
    payments: buildPaymentsDeps(env, ctx),
  };
}

export default {
  async fetch(request: Request, env: BusinessWorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const response = await handleBusinessRequest(request, url, env, businessDeps(env, ctx));
    if (response) return response;
    return json({ error: 'Not found.' }, 404);
  },
};
