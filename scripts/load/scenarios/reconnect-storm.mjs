/**
 * The moment after an outage: every open app reconnects together. All threads arm their users,
 * wait on a shared barrier, then each user performs feed-browse exactly once, simultaneously.
 * Each concurrency level is one burst of that many users; the step reports the burst's wall time
 * and latency distribution rather than a sustained rate.
 */
import { action as feedBrowse } from './feed-browse.mjs';

export const name = 'reconnect-storm';
export const description = 'Burst: c users reconnect simultaneously (shared barrier) and each opens Home once';
export const unit = Object.freeze({ label: 'feed page', perAction: 2 });
export const burst = true;

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  await feedBrowse(ctx);
}
