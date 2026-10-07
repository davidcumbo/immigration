/**
 * A realistic blend of what a signed-in minute looks like, weighted by action:
 *   50% feed-browse, 20% shorts-token, 15% shorts-engagement, 10% home-sidebar, 5% profile-view.
 * Because actions differ in size, the unit here is simply "action"; use the single-purpose
 * scenarios for per-feature costs and this one for the overall shape under load.
 */
import * as feedBrowse from './feed-browse.mjs';
import * as shortsToken from './shorts-token.mjs';
import * as shortsEngagement from './shorts-engagement.mjs';
import * as homeSidebar from './home-sidebar.mjs';
import * as profileView from './profile-view.mjs';

export const name = 'mixed';
export const description = 'Weighted mix: 50% feed, 20% shorts-token, 15% engagement, 10% sidebar, 5% profile';
export const unit = Object.freeze({ label: 'mixed action', perAction: 1 });
export const settleMs = shortsEngagement.settleMs;

/** Weights in percent; they must sum to 100 (asserted by the tests). */
export const WEIGHTS = Object.freeze([
  { weight: 50, scenario: feedBrowse },
  { weight: 20, scenario: shortsToken },
  { weight: 15, scenario: shortsEngagement },
  { weight: 10, scenario: homeSidebar },
  { weight: 5, scenario: profileView },
]);

/**
 * @param {number} roll   in [0, 1)
 * @returns {typeof WEIGHTS[number]['scenario']}
 */
export function pickScenario(roll) {
  let cursor = roll * 100;
  for (const entry of WEIGHTS) {
    cursor -= entry.weight;
    if (cursor < 0) return entry.scenario;
  }
  return WEIGHTS[WEIGHTS.length - 1].scenario;
}

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  await pickScenario(ctx.random()).action(ctx);
}
