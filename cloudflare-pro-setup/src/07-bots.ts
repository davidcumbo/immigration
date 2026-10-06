/**
 * Step 7 — Super Bot Fight Mode, through the API (PUT /zones/:id/bot_management, permission
 * "Bot Management Write"). The brief treats it as dashboard-only; the API has covered it for a
 * while. The dashboard steps in the README remain the fallback.
 *
 * INTERLOCK: SBFM runs after the custom rules and has no exception of its own. Until custom rule 1
 * (the Stripe webhook exemption) is live in FIRST position, turning SBFM on would challenge
 * Stripe's deliveries and lose payment events — so this step refuses to apply before that.
 */
import { SBFM } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { log, show } from './log.ts';
import { matches, ruleMatches, stripeWebhookRule } from './rules.ts';
import { getEntrypoint } from './rulesets.ts';

/** Fields of the GET that describe the configuration rather than set it: never compared, never sent. */
const READ_ONLY = new Set(['stale_zone_configuration', 'using_latest_model']);

/**
 * The configuration as it takes effect. A setting the plan no longer offers — legacy Bot Fight
 * Mode on a Pro zone — appears only under `stale_zone_configuration`, and still blocks some writes
 * (enable_js: false is refused while the stale fight_mode is on).
 */
function effective(config: Record<string, unknown>): Record<string, unknown> {
  const stale = (config.stale_zone_configuration ?? {}) as Record<string, unknown>;
  return { ...stale, ...config };
}

/** A switch the zone no longer reports at all is off. */
const isSet = (wanted: unknown, actual: unknown) => matches(wanted, actual) || (wanted === false && actual === undefined);

export const step: Step = {
  id: 'bots',
  title: 'Super Bot Fight Mode — with the Stripe webhook interlock',
  async run(ctx) {
    log.info(`Target: ${Object.entries(SBFM).map(([k, v]) => `${k}=${show(v)}`).join(', ')}`);

    const pathname = `/zones/${ctx.zone.id}/bot_management`;
    const current = await ctx.cf.must<Record<string, unknown>>('GET', pathname, 'Read the bot configuration');

    const custom = await getEntrypoint(ctx, 'http_request_firewall_custom');
    const guarded = ruleMatches(stripeWebhookRule(), custom?.rules?.[0]);
    if (guarded) log.ok('Interlock: the Stripe webhook exemption is the first custom rule.');

    const live = effective(current);
    const changes: Array<[string, unknown]> = [];
    const notOffered: string[] = [];
    for (const [key, value] of Object.entries(SBFM)) {
      if (isSet(value, live[key])) {
        log.ok(`${key} = ${show(value)}`);
      } else if (!(key in live)) {
        notOffered.push(key);
      } else {
        log.change(`${key}: ${show(live[key])} → ${show(value)}`);
        changes.push([key, value]);
      }
    }
    if (notOffered.length > 0) log.info(`Not offered for this zone, left alone: ${notOffered.join(', ')}`);
    if (changes.length === 0) return { status: 'unchanged', summary: 'already as configured' };

    if (!guarded) {
      const why = 'the Stripe webhook exemption is not live as the first custom rule';
      if (ctx.mode === 'plan') {
        log.warn(`Will refuse to apply while ${why}; step 2 puts it there (a full \`npm run apply\` runs step 2 first).`);
        return { status: 'planned', summary: `${changes.length} to change, once step 2 is live` };
      }
      log.error(`Refusing: ${why}. Super Bot Fight Mode would challenge Stripe and lose payment events.`);
      return { status: 'skipped', summary: `refused — ${why}` };
    }
    if (ctx.mode === 'plan') return { status: 'planned', summary: `${changes.length} to change: ${changes.map(([k]) => k).join(', ')}` };

    // Only the fields that change are sent. The configuration keeps gaining fields (the AI bot
    // policies of 2026-07, for one), and echoing back fields this project does not manage is how a
    // write gets rejected or resets something the owner set in the dashboard.
    const body = Object.fromEntries(changes);
    ctx.backup.record({
      kind: 'bot_management',
      before: Object.fromEntries(changes.map(([key]) => [key, live[key]])),
      after: body,
    });
    const written = await ctx.cf.must<Record<string, unknown>>('PUT', pathname, 'Update the bot configuration', body);
    const now = effective(written);
    const wrong = changes.filter(([key, value]) => !isSet(value, now[key])).map(([key]) => key);
    if (wrong.length > 0) throw new Error(`Cloudflare did not take: ${wrong.join(', ')}.`);
    const drifted = Object.keys(current).filter(
      (key) => !READ_ONLY.has(key) && !(key in body) && !matches(current[key], written[key]),
    );
    if (drifted.length > 0) {
      throw new Error(
        `Written, but fields this project does not manage changed too: ${drifted
          .map((key) => `${key} ${show(current[key])} → ${show(written[key])}`)
          .join(', ')}. Restore them in the dashboard or with \`npm run rollback\`.`,
      );
    }
    log.ok('Super Bot Fight Mode configuration written and verified; every other field unchanged.');
    return { status: 'applied', summary: `changed: ${changes.map(([k]) => k).join(', ')}` };
  },
};

if (isMain(import.meta.url)) await runStandalone(step);
