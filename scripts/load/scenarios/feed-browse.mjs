/**
 * Opening Home and scrolling once: GET /api/feed/page?page=0 then ?page=1 with the same bearer.
 *
 * What the Worker does per page (worker/index.ts handleFeedPage): confirm the session (one
 * GET /auth/v1/user per token per 60 s), read the page from KV or — on a miss — one
 * get_cached_feed_page RPC, then ALWAYS one rec_blocked_among RPC for the authors on the page.
 * So a warm cache still costs one PostgREST call per page; this scenario measures exactly that.
 */
export const name = 'feed-browse';
export const description = 'Home open + one scroll: GET /api/feed/page?page=0 then page=1 (2 feed pages per action)';
export const unit = Object.freeze({ label: 'feed page', perAction: 2 });

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  await ctx.fetch('/api/feed/page?page=0');
  await ctx.fetch('/api/feed/page?page=1');
}
