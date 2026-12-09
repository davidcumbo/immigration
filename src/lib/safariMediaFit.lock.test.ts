/**
 * Safari / WebKit: absolute media with dual-axis auto size + percentage maxes +
 * translate centering squashes landscape (story viewer, 2026-12-09). Lock the
 * forbidden class strings out of the tree so Chrome and native apps keep the
 * Safari-safe replacements (inset-0 object-contain, or width-first h-auto).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, '..');

const FORBIDDEN = [
  'h-auto w-auto max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 object-contain',
  'max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 object-contain',
  'left-1/2 top-1/2 h-auto w-auto max-h-full max-w-full',
  // CSS equivalent of the story-editor squash (pre-1.0.397).
  'left: 50%;\n  top: 50%;\n  width: auto;\n  height: auto;\n  max-width: 100%;\n  max-height: 100%;',
  'left: 50%; top: 50%; width: auto; height: auto; max-width: 100%; max-height: 100%;',
];

const SKIP_DIR = new Set(['node_modules', 'dist', 'dist-console', '.git']);
const EXT = new Set(['.ts', '.tsx', '.css', '.mjs']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, out);
    else if ([...EXT].some((e) => name.endsWith(e))) out.push(path);
  }
  return out;
}

describe('Safari media fit — forbid dual-axis max% + translate contain', () => {
  it('no source file reintroduces the story/Safari squash pattern', () => {
    const files = walk(srcRoot);
    const hits: string[] = [];
    for (const file of files) {
      // This lock file documents the forbidden strings.
      if (file.endsWith('safariMediaFit.lock.test.ts')) continue;
      if (file.endsWith('storyReflectiveMirror.lock.test.ts')) continue;
      const text = readFileSync(file, 'utf8');
      for (const needle of FORBIDDEN) {
        if (text.includes(needle)) hits.push(`${relative(srcRoot, file)}: ${needle}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
