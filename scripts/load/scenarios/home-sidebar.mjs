/**
 * The Home right rail: GET /api/home/sidebar.
 *
 * One global cache entry for every caller (worker/cache/homeSidebar.ts). A hit costs the database
 * nothing beyond the session confirmation; a miss is talent_list_open_jobs + 4 table reads, once per
 * 2 minutes for the whole population.
 */
export const name = 'home-sidebar';
export const description = 'Home right rail: GET /api/home/sidebar (1 sidebar open per action)';
export const unit = Object.freeze({ label: 'sidebar open', perAction: 1 });

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  await ctx.fetch('/api/home/sidebar');
}
