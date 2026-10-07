/**
 * Minting playback tokens for one Shorts feed window: POST /api/shorts/playback-token with the
 * twelve fixture ids.
 *
 * Per request (worker/index.ts handleShortsPlaybackToken): session confirmation, the per-user
 * Durable Object rate limit, the shared playback facts (KV; a miss is one shorts_playback_facts
 * RPC for the missing ids), then ONE rec_blocked_among for the batch's authors. Anything the fast
 * path cannot decide falls back to shorts_get_one per id — the fixtures answer every id, so a
 * shorts_get_one in the counters means a cache or shape problem worth looking at.
 */
import { FIXTURE_SHORT_IDS } from '../fixtures.mjs';

export const name = 'shorts-token';
export const description = 'Playback tokens for a 12-Short window: POST /api/shorts/playback-token (1 mint per action)';
export const unit = Object.freeze({ label: 'token mint (12 Shorts)', perAction: 1 });

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  await ctx.fetch('/api/shorts/playback-token', { method: 'POST', json: { short_ids: [...FIXTURE_SHORT_IDS] } });
}
