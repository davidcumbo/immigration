import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LONG_CACHED_FOLDERS, NOT_FOUND_PAGE, missingFileNotFound } from '../vite/missingFileNotFound.ts';

/**
 * Every folder that public/_headers caches for a year must answer a missing file with a
 * 404 — otherwise the single-page fallback (index.html, 200) inherits the year-long cache.
 * See vite/missingFileNotFound.ts for the incident.
 */
const headers = fs.readFileSync(path.join(process.cwd(), 'public/_headers'), 'utf8');

function immutableFolders() {
  const folders = new Set();
  let current = null;
  for (const line of headers.split(/\r?\n/)) {
    if (/^\/\S*$/.test(line)) current = line;
    else if (current && /immutable/.test(line)) {
      const first = current.split('/').filter(Boolean)[0];
      // A rule for one file at the root (no folder of its own) has no misses to guard.
      if (first && current.includes('/', 1)) folders.add(first);
    }
  }
  return [...folders].sort();
}

describe('missing files in year-cached folders', () => {
  it('covers every folder public/_headers caches for a year', () => {
    const covered = new Set(LONG_CACHED_FOLDERS);
    const missing = immutableFolders().filter((folder) => !covered.has(folder));
    expect(missing).toEqual([]);
    expect(immutableFolders()).toContain('assets');
  });

  it('writes a 404 page into each folder after the build', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-'));
    const plugin = missingFileNotFound();
    plugin.configResolved({ root: outDir, build: { outDir: 'dist' } });
    plugin.closeBundle();
    for (const folder of LONG_CACHED_FOLDERS) {
      expect(fs.readFileSync(path.join(outDir, 'dist', folder, '404.html'), 'utf8')).toBe(NOT_FOUND_PAGE);
    }
    // Never a top-level 404.html: that would switch Pages out of single-page mode and break
    // every deep link (/profile/…).
    expect(fs.existsSync(path.join(outDir, 'dist', '404.html'))).toBe(false);
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('is not the app', () => {
    expect(NOT_FOUND_PAGE).not.toMatch(/<script/i);
  });
});
