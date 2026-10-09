/**
 * Step 6 — security level, Browser Integrity Check and TLS 1.3.
 *
 * security_level stays `medium`: `under_attack` is an incident lever only
 * (scripts/cloudflare-security.mjs at the repo root), never a steady state — it puts a challenge
 * in front of every visitor and every crawler.
 */
import { SECURITY_SETTINGS } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { ensureZoneSettings } from './settings.ts';

export const step: Step = {
  id: 'security',
  title: 'Security settings — security level, Browser Integrity Check, TLS 1.3',
  run: (ctx) => ensureZoneSettings(ctx, SECURITY_SETTINGS),
};

if (isMain(import.meta.url)) await runStandalone(step);
