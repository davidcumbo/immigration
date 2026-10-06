/**
 * Step 4 — speed: Polish (lossy + WebP), Early Hints, Speed Brain; Rocket Loader pinned off.
 * Why each one, and why not the dashboard's one-click bundle, is in config.ts (SPEED_SETTINGS).
 *
 * Polish acts on images Cloudflare caches from the origin. On this site the static images come
 * from Pages and members' media from the Worker (already compressed on the device and measured
 * before storage); in a 2026-10-06 check no Pages-served PNG came back polished, so treat its
 * effect here as unproven rather than assumed.
 */
import { SPEED_SETTINGS } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { ensureZoneSettings } from './settings.ts';

export const step: Step = {
  id: 'polish',
  title: 'Speed — Polish lossy + WebP, Early Hints, Speed Brain (Rocket Loader stays off)',
  run: (ctx) => ensureZoneSettings(ctx, SPEED_SETTINGS),
};

if (isMain(import.meta.url)) await runStandalone(step);
