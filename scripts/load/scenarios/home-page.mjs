/**
 * Opening Home through the aggregator and scrolling once: GET /api/home/page, then the cursor it
 * returned. One request assembles the whole page (worker/feed/aggregator.ts): shared leaves from
 * KV (ranker settings, the three pools, hydrated cards), the viewer's vector from KV, ranking in
 * memory, and ONE database call per page (feed_page_overlay). On a warm cache the counters should
 * show ≈ 1 PostgREST call per Home page and no feed_pool_* / feed_viewer_vector calls at all —
 * the comparison to make against `feed-browse` (today's path).
 *
 * 404 AGGREGATOR_OFF is the rollout switch: wrangler dev must run with
 * --var HOME_AGGREGATOR:on --var HOME_AGGREGATOR_PERCENT:100. Distinct outcome, not an error.
 */
export const name = 'home-page';
export const description = 'Home open + one scroll through the aggregator: GET /api/home/page then ?cursor= (2 Home pages per action)';
export const unit = Object.freeze({ label: 'Home page', perAction: 2 });

/**
 * @param {number} status
 * @param {string} body
 * @returns {string | null}
 */
export function classify(status, body) {
  if (status === 404 && body.includes('AGGREGATOR_OFF')) return 'aggregator_off';
  return null;
}

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  const first = await ctx.fetch('/api/home/page', {}, { classify });
  if (first.status !== 200) return;
  const payload = /** @type {{ cursor?: unknown } | null} */ (first.json());
  const cursor = payload && typeof payload.cursor === 'string' ? payload.cursor : null;
  if (cursor) await ctx.fetch(`/api/home/page?cursor=${encodeURIComponent(cursor)}`, {}, { classify });
}
