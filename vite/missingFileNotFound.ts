import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * A request for a file that does not exist, in a folder whose files are cached for a year,
 * must be answered "404, do not cache" — never with the app.
 *
 * Why: Cloudflare Pages runs this project as a single-page app, so ANY path it cannot match
 * is answered with index.html and status 200. public/_headers gives every path under
 * /assets/* (and the other folders below) `Cache-Control: public, max-age=31536000,
 * immutable`, and that header lands on the fallback too. On 2026-10-05, seconds after a
 * deploy, three requests for new chunk names reached the previous deployment, got index.html
 * as "JavaScript, immutable for a year", and the CDN kept it: those pages stopped opening.
 *
 * Pages serves the nearest 404.html walking up from the requested path, and only falls back
 * to the SPA when there is none. A 404.html inside each of these folders turns a miss there
 * into a real 404 — which Pages sends with `Cache-Control: no-store` — while every other path
 * keeps the single-page fallback (verified on a preview deployment, 2026-10-06).
 *
 * Written by the build, not kept in public/: scripts/canvas-build.mjs --clean deletes
 * public/canvas, and a file that can be deleted by a rebuild is not a control.
 */
export const LONG_CACHED_FOLDERS = ['assets', 'covers', 'blog-covers', 'canvas', 'market-categories', 'story-end-emoji', 'geo'] as const;

export const NOT_FOUND_PAGE =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Not found</title><p>Not found.</p></html>\n';

export function missingFileNotFound(folders: readonly string[] = LONG_CACHED_FOLDERS): Plugin {
  let outDir = 'dist';
  return {
    name: 'himmih-missing-file-not-found',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      for (const folder of folders) {
        const dir = path.join(outDir, folder);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, '404.html'), NOT_FOUND_PAGE);
      }
    },
  };
}
