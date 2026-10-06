/**
 * Reading and writing a phase's entry-point ruleset — the one flow shared by the managed, custom
 * and rate-limiting steps (and by rollback): show the diff, validate, back up, write, read back.
 *
 * A ruleset write replaces the whole rule list in one versioned, atomic update: if Cloudflare
 * rejects any rule (a typo in an expression, a plan limit), nothing changes.
 */
import { CloudflareError } from './api.ts';
import { LIMITS } from './config.ts';
import type { Context, Outcome } from './context.ts';
import { color, log } from './log.ts';
import { describeChanges, isOurs, ruleMatches, sameRules, type Mark, type Rule } from './rules.ts';

export interface Ruleset {
  id: string;
  name: string;
  kind: string;
  phase: string;
  rules?: Rule[];
}

/** The zone's entry point for a phase, or null when the zone has never had one. */
export async function getEntrypoint(ctx: Context, phase: string): Promise<Ruleset | null> {
  const pathname = `/zones/${ctx.zone.id}/rulesets/phases/${phase}/entrypoint`;
  const response = await ctx.cf.request<Ruleset>('GET', pathname);
  if (response.ok) return response.result;
  if (response.status === 404) return null;
  throw new CloudflareError(`Read the ${phase} rules`, response.status, response.errors, pathname);
}

/**
 * Like getEntrypoint, but when the token cannot read the phase it first prints what the step
 * WOULD deploy — so the plan is reviewable before the right token exists.
 */
export async function readEntrypointOrShow(ctx: Context, phase: string, desired: () => Rule[], note?: string) {
  try {
    return await getEntrypoint(ctx, phase);
  } catch (error) {
    if (error instanceof CloudflareError && error.isPermission) {
      log.warn(`This token cannot read the live ${phase} rules. What this step would deploy:`);
      printRules(desired().map((rule) => ({ mark: 'add' as const, rule })));
      if (note) log.info(note);
    }
    throw error;
  }
}

const MARKS: Record<Mark, string> = {
  add: color.green('+ add   '),
  change: color.cyan('~ change'),
  same: color.dim('= same  '),
  keep: color.dim('· keep  '),
  remove: color.red('- remove'),
};

const clip = (text: string, max = 260) => (text.length > max ? `${text.slice(0, max)}… (${text.length} chars)` : text);

export function printRules(lines: Array<{ mark: Mark; rule: Rule }>): void {
  let position = 0;
  for (const { mark, rule } of lines) {
    const index = mark === 'remove' ? '  ' : String(++position).padStart(2);
    console.log(`  ${MARKS[mark]} ${index}. ${rule.action.padEnd(17)} ${rule.description ?? color.dim('(no description)')}`);
    if (mark !== 'add' && mark !== 'change') continue;
    log.detail(`when: ${clip(rule.expression)}`);
    const params = rule.action_parameters;
    if (params && Object.keys(params).length > 0) log.detail(`with: ${clip(JSON.stringify(params))}`);
    if (rule.ratelimit) {
      const r = rule.ratelimit;
      log.detail(
        `rate: ${r.requests_per_period} requests / ${r.period}s per ${r.characteristics.join(' + ')}, then ${rule.action} for ${r.mitigation_timeout}s`,
      );
    }
  }
}

export interface PhasePlan {
  phase: string;
  /** Name for the entry point when the zone has none yet. */
  name: string;
  existing: Ruleset | null;
  final: Rule[];
  /** Live rules a merge deliberately dropped (shown as removals). */
  replaced?: Rule[];
  limit?: number;
}

/** Shows the diff; then, on --apply, backs up, writes the whole list, and reads it back. */
export async function reconcilePhase(ctx: Context, plan: PhasePlan): Promise<Outcome> {
  const live = plan.existing?.rules ?? [];
  printRules(describeChanges(plan.final, live, plan.replaced));

  if (plan.limit !== undefined && plan.final.length > plan.limit) {
    throw new Error(`${plan.final.length} rules would exceed the plan's limit of ${plan.limit} in ${plan.phase}. Nothing was changed.`);
  }
  const tooLong = plan.final.filter((r) => r.expression.length > LIMITS.expressionChars);
  if (tooLong.length > 0) {
    throw new Error(`Expression longer than ${LIMITS.expressionChars} chars: ${tooLong.map((r) => r.description).join('; ')}`);
  }

  const ours = plan.final.filter(isOurs).length;
  if (sameRules(plan.final, live)) return { status: 'unchanged', summary: `${ours} rule(s) of ours live and in order` };
  if (ctx.mode === 'plan') {
    return { status: 'planned', summary: `${plan.final.length} rule(s) after the change, ${ours} of them ours` };
  }

  ctx.backup.record({ kind: 'ruleset', phase: plan.phase, rulesetId: plan.existing?.id ?? null, before: live });
  const zone = `/zones/${ctx.zone.id}`;
  if (plan.existing) {
    await ctx.cf.must('PUT', `${zone}/rulesets/${plan.existing.id}`, `Update the ${plan.phase} rules`, { rules: plan.final });
  } else {
    await ctx.cf.must('POST', `${zone}/rulesets`, `Create the ${plan.phase} entry point`, {
      name: plan.name,
      kind: 'zone',
      phase: plan.phase,
      rules: plan.final,
    });
  }

  const after = (await getEntrypoint(ctx, plan.phase))?.rules ?? [];
  if (!sameRules(plan.final, after)) {
    const at = plan.final.findIndex((rule, i) => !ruleMatches(rule, after[i]));
    throw new Error(
      `Written, but the read-back of ${plan.phase} differs from what was sent (first at position ${at + 1}). ` +
        'Check it in the dashboard; `npm run rollback` restores the previous state.',
    );
  }
  log.ok(`${plan.final.length} rule(s) live in ${plan.phase}, read back and verified.`);
  return { status: 'applied', summary: `${plan.final.length} rule(s) live, ${ours} of them ours` };
}
