/**
 * Step 3 — rate limiting (http_ratelimit). The Pro plan has two slots: the `[immi-bot]` edge flood
 * backstop on /api/ holds one, this project's SSO-handoff limit takes the other.
 *
 * Rate limiting rules have their own phase; the brief's `ratelimit` block on a custom rule is not
 * a thing the custom-rules phase accepts.
 */
import { LIMITS } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { isOurs, mergeOursLast, nonProRateLimitFields, ssoRateLimitRule } from './rules.ts';
import { readEntrypointOrShow, reconcilePhase } from './rulesets.ts';

const PHASE = 'http_ratelimit';

export const step: Step = {
  id: 'ratelimit',
  title: 'Rate limiting — Ads/Business sign-in handoff',
  async run(ctx) {
    const ours = [ssoRateLimitRule()];
    for (const rule of ours) {
      const disallowed = nonProRateLimitFields(rule);
      if (disallowed.length > 0) {
        throw new Error(`The Pro plan does not allow ${disallowed.join(', ')} in a rate-limiting expression (${rule.description}).`);
      }
    }

    const existing = await readEntrypointOrShow(ctx, PHASE, () => ours);
    const live = existing?.rules ?? [];
    const final = mergeOursLast(live, ours);
    if (final.length > LIMITS.rateLimitRules) {
      const others = live.filter((r) => !isOurs(r)).map((r) => `"${r.description ?? r.expression}"`);
      throw new Error(
        `The plan allows ${LIMITS.rateLimitRules} rate-limiting rules and ${others.length} other rule(s) hold the slots: ` +
          `${others.join(', ')}. Nothing was changed.`,
      );
    }
    return reconcilePhase(ctx, { phase: PHASE, name: 'immitrip rate limiting', existing, final, limit: LIMITS.rateLimitRules });
  },
};

if (isMain(import.meta.url)) await runStandalone(step);
