/**
 * Step 2 — WAF custom rules (http_request_firewall_custom).
 *
 * Ours go first, the `[immi-bot]` bot-defense rules and any hand-made rules follow unchanged.
 * See rules.ts for each rule and for why the order is the security design.
 */
import { BOT_DEFENSE_MARKER, LIMITS, NOT_APPLIED } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { log } from './log.ts';
import { desiredCustomRules, mergeOursFirst } from './rules.ts';
import { readEntrypointOrShow, reconcilePhase } from './rulesets.ts';

const PHASE = 'http_request_firewall_custom';

export const step: Step = {
  id: 'custom',
  title: 'WAF custom rules — webhook and link-preview exemptions, countries, admin area',
  async run(ctx) {
    const existing = await readEntrypointOrShow(
      ctx,
      PHASE,
      () => desiredCustomRules([]).rules,
      'Rule 5 is only added when no live rule already challenges an empty User-Agent ([immi-bot] 5/5 does).',
    );
    const live = existing?.rules ?? [];
    const { rules: ours, coveredBy } = desiredCustomRules(live);
    if (coveredBy) log.info(`${NOT_APPLIED.emptyUserAgent} Live rule: "${coveredBy.description}".`);

    const botRules = live.filter((r) => (r.description ?? '').startsWith(BOT_DEFENSE_MARKER)).length;
    if (botRules > 0) log.info(`${botRules} ${BOT_DEFENSE_MARKER} rule(s) live — kept, unchanged, after ours.`);
    else log.warn(`No ${BOT_DEFENSE_MARKER} rules are live. Restore them with \`npm run cf:bots apply\` at the repo root.`);

    return reconcilePhase(ctx, {
      phase: PHASE,
      name: 'immitrip custom rules',
      existing,
      final: mergeOursFirst(live, ours),
      limit: LIMITS.customRules,
    });
  },
};

if (isMain(import.meta.url)) await runStandalone(step);
