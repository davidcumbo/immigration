/**
 * Step 4 — Polish: lossy compression, and WebP for browsers that accept it.
 *
 * The brief's configuration rule (`polish: "webp"` on expression `true`) is exactly the zone-wide
 * `webp: on` setting; the setting needs no extra token permission and no ruleset of its own.
 * Polish acts on images Cloudflare caches from the origin — the static images Pages serves
 * (covers, blog covers, icons, canvas). Members' photos are already compressed on the device and
 * measured by the Worker before they are stored.
 */
import { POLISH_SETTINGS } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { ensureZoneSettings } from './settings.ts';

export const step: Step = {
  id: 'polish',
  title: 'Polish — lossy + WebP',
  run: (ctx) => ensureZoneSettings(ctx, POLISH_SETTINGS),
};

if (isMain(import.meta.url)) await runStandalone(step);
