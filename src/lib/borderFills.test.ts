import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `bg-border` is a LINE colour. In high contrast (Acessibilidade › Visão) the border is strong on
 * purpose — frames and dividers show at 3:1 and more — so a box filled with it puts its words at
 * ~3:1 (the modal audit, 2026-11-07: "Despesas Incluídas" in Publicar Alojamento, 2.9–3.5:1). A box
 * that holds words is `bg-surface-2` (a dialog turns it into its glass disc); a field is `bg-input`.
 * A hover fill (`hover:bg-border`) is handled for high contrast in src/index.css.
 *
 * What may stay filled with the border: a line (a divider, a handle, the hairlines of a grid), and
 * the few shapes below that hold no words.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LINE = /(?:^|[\s'"`])(?:h-px|w-px|h-\[1px\]|w-\[1px\]|h-0\.5|w-0\.5|h-1|gap-\[[\d.]+px\])(?=[\s'"`]|$)/;
const ALLOWED: Array<[file: string, snippet: string, why: string]> = [
  ['src/components/ui/Switch.tsx', "'bg-border'", 'the track of an unchecked switch: it must show, in high contrast too'],
  ['src/components/Avatar.tsx', 'flex items-center justify-center bg-border', 'the no-photo disc around a glyph (coverflowGallery.css restates its colour)'],
  ['src/components/shorts/ViralShortsRow.tsx', 'border-2 border-accent bg-border', 'the ring behind a profile picture'],
  ['src/pages/AccommodationsPage.tsx', 'aspect-square bg-border', 'a photo tile while the photo loads'],
];

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('the border colour is never the fill under words', () => {
  it('every resting `bg-border` is a line or a listed shape without words', () => {
    const offenders: string[] = [];
    for (const file of sources(path.join(ROOT, 'src'))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        // `bg-border` as a whole class: not `hover:bg-border`, not `bg-border/60`, not `bg-border-x`.
        if (!/(?<![\w:/-])bg-border(?![\w/-])/.test(line)) return;
        if (LINE.test(line)) return;
        if (ALLOWED.some(([f, snippet]) => f === rel && line.includes(snippet))) return;
        offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
      });
    }
    expect(offenders, 'use bg-surface-2 for a box with words, bg-input for a field').toEqual([]);
  });

  it('every listed exception still exists (a stale entry would hide a new one)', () => {
    for (const [file, snippet, why] of ALLOWED) {
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8'), `${file}: ${why}`).toContain(snippet);
    }
  });
});
