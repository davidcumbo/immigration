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

/** Fields a Pro/Business zone may write. Read-only fields of the GET (model flags, staleness) are never sent. */
export const BOT_WRITABLE_FIELDS = [
  'ai_bots_protection',
  'crawler_protection',
  'enable_js',
  'fight_mode',
  'is_robots_txt_managed',
  'optimize_wordpress',
  'sbfm_definitely_automated',
  'sbfm_likely_automated',
  'sbfm_static_resource_protection',
  'sbfm_verified_bots',
] as const;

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

    const changes: Array<[string, unknown]> = [];
    const notOffered: string[] = [];
    for (const [key, value] of Object.entries(SBFM)) {
      if (!(key in current)) {
        notOffered.push(key);
      } else if (matches(value, current[key])) {
        log.ok(`${key} = ${show(value)}`);
      } else {
        log.change(`${key}: ${show(current[key])} → ${show(value)}`);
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

    // PUT replaces the configuration, so send every writable field the zone has, with ours applied.
    const body: Record<string, unknown> = {};
    for (const key of BOT_WRITABLE_FIELDS) if (key in current) body[key] = current[key];
    for (const [key, value] of changes) body[key] = value;
    ctx.backup.record({
      kind: 'bot_management',
      before: Object.fromEntries(changes.map(([key]) => [key, current[key]])),
      after: Object.fromEntries(changes),
    });
    const written = await ctx.cf.must<Record<string, unknown>>('PUT', pathname, 'Update the bot configuration', body);
    const wrong = changes.filter(([key, value]) => !matches(value, written[key])).map(([key]) => key);
    if (wrong.length > 0) throw new Error(`Cloudflare did not take: ${wrong.join(', ')}.`);
    log.ok('Super Bot Fight Mode configuration written and verified.');
    return { status: 'applied', summary: `changed: ${changes.map(([k]) => k).join(', ')}` };
  },
};

if (isMain(import.meta.url)) await runStandalone(step);
