/**
 * The scenario registry. A scenario is one user action, replayed by many simulated users:
 *
 *   {
 *     name, description,
 *     unit: { label, perAction }   what one action is worth in product terms (2 feed pages, 1 Short…)
 *     settleMs?                    wait after a step before reading the fake's counters (async pipelines)
 *     burst?                       true: every simulated user fires exactly once, simultaneously
 *     async action(ctx)            the action; see ScenarioContext in gen.mjs
 *   }
 */
import * as feedBrowse from './feed-browse.mjs';
import * as homeSidebar from './home-sidebar.mjs';
import * as profileView from './profile-view.mjs';
import * as shortsEngagement from './shorts-engagement.mjs';
import * as shortsToken from './shorts-token.mjs';
import * as loginStorm from './login-storm.mjs';
import * as reconnectStorm from './reconnect-storm.mjs';
import * as mixed from './mixed.mjs';
import * as homePage from './home-page.mjs';
import * as dbEvent from './db-event.mjs';
import * as mixedAggregator from './mixed-aggregator.mjs';

/**
 * @typedef {object} Scenario
 * @property {string} name
 * @property {string} description
 * @property {{ label: string, perAction: number }} unit
 * @property {number} [settleMs]
 * @property {boolean} [burst]
 * @property {(ctx: import('../gen.mjs').ScenarioContext) => Promise<unknown>} action
 */

/** @type {Record<string, Scenario>} */
export const SCENARIOS = Object.fromEntries(
  [feedBrowse, homeSidebar, profileView, shortsEngagement, shortsToken, loginStorm, reconnectStorm, mixed, homePage, dbEvent, mixedAggregator]
    .map((module) => [module.name, /** @type {Scenario} */ (module)]),
);

/**
 * @param {string} name
 * @returns {Scenario}
 */
export function loadScenario(name) {
  const scenario = SCENARIOS[name];
  if (!scenario) {
    const error = new Error(`Unknown scenario "${name}". Available:\n${listScenarios()}`);
    error.name = 'ScenarioNotFound';
    throw error;
  }
  return scenario;
}

/** One line per scenario, for --help and the unknown-scenario error. */
export function listScenarios() {
  const width = Math.max(...Object.keys(SCENARIOS).map((n) => n.length)) + 2;
  return Object.values(SCENARIOS).map((s) => `  ${s.name.padEnd(width)}${s.description}`).join('\n');
}
