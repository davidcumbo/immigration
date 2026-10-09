/**
 * Runs every step in order. A failing step is reported and the next one still runs; the summary
 * at the end lists what is unchanged, what would change (plan), what was applied, and what failed.
 *
 *   npm run setup   → plan: read the live zone, print every difference, write nothing
 *   npm run apply   → apply: back up, write, read back; then `npm run rollback` can undo it
 *
 * Order matters: the custom rules (2) must be live before Super Bot Fight Mode (7) — see 07-bots.ts.
 */
import { step as wafManaged } from './01-waf-managed.ts';
import { step as wafCustom } from './02-waf-custom.ts';
import { step as rateLimiting } from './03-rate-limiting.ts';
import { step as polish } from './04-polish.ts';
import { step as cache } from './05-cache.ts';
import { step as securityMisc } from './06-security-misc.ts';
import { step as bots } from './07-bots.ts';
import { createContext, exitCode, printSummary, runStep, type Report } from './context.ts';
import { log } from './log.ts';

const STEPS = [wafManaged, wafCustom, rateLimiting, polish, cache, securityMisc, bots];

try {
  const ctx = await createContext();
  const reports: Report[] = [];
  for (const [index, step] of STEPS.entries()) {
    reports.push(await runStep(ctx, step, `${index + 1}/${STEPS.length}`));
  }
  printSummary(ctx, reports);
  process.exitCode = exitCode(ctx.mode, reports);
} catch (error) {
  log.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
