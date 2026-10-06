/**
 * Step 1 — WAF managed rules: the Cloudflare Managed Ruleset and the OWASP Core Ruleset in the
 * zone's http_request_firewall_managed entry point, plus leaked credentials detection.
 *
 * The Exposed Credentials Check ruleset is off by default — see POLICY.managed in config.ts.
 */
import { CloudflareError } from './api.ts';
import { MANAGED_RULESETS, OWASP_ANOMALY_RULE, POLICY } from './config.ts';
import { isMain, runStandalone, type Context, type Outcome, type Status, type Step } from './context.ts';
import { log } from './log.ts';
import { desiredManagedRules, mergeManaged, type ManagedIds } from './rules.ts';
import { readEntrypointOrShow, reconcilePhase, type Ruleset } from './rulesets.ts';

const PHASE = 'http_request_firewall_managed';

/** Managed ruleset ids come from the zone's own listing, matched by name — never from a hard-coded id. */
async function resolveIds(ctx: Context): Promise<ManagedIds> {
  const zone = `/zones/${ctx.zone.id}`;
  const listed = await ctx.cf.must<Ruleset[]>('GET', `${zone}/rulesets`, 'List the zone rulesets');
  const idOf = ({ name, knownId }: { name: string; knownId: string }) => {
    const found = listed.find((r) => r.kind === 'managed' && r.name === name);
    if (!found) throw new Error(`"${name}" is not offered to this zone (${ctx.zone.plan} plan).`);
    if (found.id !== knownId) log.info(`${name} is ${found.id} here (expected ${knownId}); using the zone's id.`);
    return found.id;
  };
  const ids: ManagedIds = {
    cloudflare: idOf(MANAGED_RULESETS.cloudflare),
    owasp: idOf(MANAGED_RULESETS.owasp),
    exposedCredentials: idOf(MANAGED_RULESETS.exposedCredentials),
    owaspAnomalyRule: OWASP_ANOMALY_RULE.knownId,
  };

  // The rule that carries the OWASP score threshold, looked up inside the managed ruleset.
  const pathname = `${zone}/rulesets/${ids.owasp}`;
  const owasp = await ctx.cf.request<Ruleset>('GET', pathname);
  if (owasp.ok) {
    const anomaly = owasp.result.rules?.find((r) => (r.description ?? '').startsWith(OWASP_ANOMALY_RULE.descriptionPrefix));
    if (!anomaly?.id) throw new Error('Rule 949110 (Inbound Anomaly Score Exceeded) is missing from the OWASP ruleset.');
    ids.owaspAnomalyRule = anomaly.id;
  } else {
    const error = new CloudflareError('Read the OWASP Core Ruleset', owasp.status, owasp.errors, pathname);
    // A plan may still show the documented id; an apply never writes an id it could not confirm.
    if (ctx.mode === 'apply' || !error.isPermission) throw error;
    log.info(`OWASP rule 949110 not readable with this token; showing its documented id ${OWASP_ANOMALY_RULE.knownId}.`);
  }
  return ids;
}

async function rulesetPart(ctx: Context): Promise<Outcome> {
  const ids = await resolveIds(ctx);
  const ours = desiredManagedRules(ids);
  const existing = await readEntrypointOrShow(ctx, PHASE, () => ours);
  const { rules, replaced } = mergeManaged(existing?.rules ?? [], ours);
  if (replaced.length > 0) log.warn(`${replaced.length} live rule(s) already run one of these rulesets; ours replace them.`);
  return reconcilePhase(ctx, { phase: PHASE, name: 'immitrip managed rules', existing, final: rules, replaced });
}

/** Leaked credentials detection (`/leaked-credential-checks`), Cloudflare's successor to the ECC ruleset. */
async function leakedCredentialsPart(ctx: Context): Promise<Status> {
  const want = POLICY.managed.leakedCredentialsDetection;
  const pathname = `/zones/${ctx.zone.id}/leaked-credential-checks`;
  const current = await ctx.cf.must<{ enabled: boolean }>('GET', pathname, 'Read leaked credentials detection');
  const label = (on: boolean) => (on ? 'on' : 'off');
  if (current.enabled === want) {
    log.ok(`leaked credentials detection = ${label(want)}`);
    return 'unchanged';
  }
  log.change(`leaked credentials detection: ${label(current.enabled)} → ${label(want)}`);
  if (ctx.mode === 'plan') return 'planned';
  ctx.backup.record({ kind: 'leaked_credentials', before: current.enabled, after: want });
  const written = await ctx.cf.must<{ enabled: boolean }>('POST', pathname, 'Set leaked credentials detection', { enabled: want });
  if (written.enabled !== want) throw new Error(`Leaked credentials detection answered enabled=${written.enabled}.`);
  log.ok(`leaked credentials detection → ${label(want)} (verified)`);
  return 'applied';
}

export const step: Step = {
  id: 'waf',
  title: 'WAF managed rules — Cloudflare Managed + OWASP Core, leaked credentials detection',
  async run(ctx) {
    const rules = await rulesetPart(ctx);
    const leaked = await leakedCredentialsPart(ctx);
    const statuses = [rules.status, leaked];
    const status: Status = statuses.includes('applied') ? 'applied' : statuses.includes('planned') ? 'planned' : 'unchanged';
    return { status, summary: `${rules.summary}; leaked credentials detection ${leaked}` };
  },
};

if (isMain(import.meta.url)) await runStandalone(step);
