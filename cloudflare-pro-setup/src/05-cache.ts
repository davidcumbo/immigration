/**
 * Step 5 — cache and transport: HTTPS everywhere, HTTP/3, and the browser cache left to the
 * origin's own headers. Why browser_cache_ttl stays 0 is in config.ts (CACHE_SETTINGS).
 */
import { CACHE_SETTINGS, NOT_APPLIED } from './config.ts';
import { isMain, runStandalone, type Step } from './context.ts';
import { log } from './log.ts';
import { ensureZoneSettings } from './settings.ts';

export const step: Step = {
  id: 'cache',
  title: 'Cache and transport — Always Use HTTPS, HTTP/3, browser cache TTL',
  run(ctx) {
    log.info(`Not sent: ${NOT_APPLIED.cache_ttl_min}`);
    log.info(`Not sent: ${NOT_APPLIED.minify}`);
    log.info('browser_cache_ttl stays 0 (respect the origin): 1800 would hold the previous deploy for 30 min — see config.ts.');
    return ensureZoneSettings(ctx, CACHE_SETTINGS);
  },
};

if (isMain(import.meta.url)) await runStandalone(step);
