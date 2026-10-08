/**
 * One Short watched: POST /api/events/shorts with the batch the player sends for one video.
 *
 * With ENGAGEMENT_PIPELINE=on the Worker answers 202 and enqueues; the queue consumer applies up to
 * 100 messages per shorts_ingest_engagement_batch call, within max_batch_timeout (5 s). The
 * database cost per Short watched is therefore a fraction of a call — which is why this scenario
 * waits `settleMs` after each step before reading the fake's counters.
 *
 * 404 PIPELINE_OFF is the rollout switch saying "use the direct RPC": a distinct outcome, not an
 * error. It means wrangler dev was started without --var ENGAGEMENT_PIPELINE:on.
 */
import { FIXTURE_SHORT_IDS } from '../fixtures.mjs';

export const name = 'shorts-engagement';
export const description = 'One Short watched: POST /api/events/shorts (1-Short batch → queue → 1 DB call per ≤100)';
export const unit = Object.freeze({ label: 'Short watched', perAction: 1 });
/** Queue max_batch_timeout is 5 s (wrangler.worker.jsonc); give the consumer time to flush. */
export const settleMs = 6500;

/**
 * @param {number} status
 * @param {string} body
 * @returns {string | null}
 */
export function classify(status, body) {
  if (status === 202) return 'ok';
  if (status === 404 && body.includes('PIPELINE_OFF')) return 'pipeline_off';
  if (status === 503 && body.includes('QUEUE_UNAVAILABLE')) return 'queue_unavailable';
  return null;
}

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  const shortId = FIXTURE_SHORT_IDS[Math.floor(ctx.random() * FIXTURE_SHORT_IDS.length)];
  const watchMs = 3000 + Math.floor(ctx.random() * 20_000);
  const percent = Math.min(100, Math.round(watchMs / 240));
  const events = [
    { type: 'impression' },
    { type: 'view', watch_ms: Math.min(watchMs, 2000) },
    { type: 'watch', watch_ms: watchMs, percent },
  ];
  if (percent >= 95) events.push({ type: 'completed', percent: 100 });
  else if (ctx.random() < 0.3) events.push({ type: 'skipped', percent });
  await ctx.fetch('/api/events/shorts', {
    method: 'POST',
    json: { id: ctx.uuid(), items: [{ shortId, surface: 'for_you', events }] },
  }, { classify });
}
