#!/usr/bin/env node
/**
 * Checks a screen against the reference screen, /profile/edit.
 *
 * The rules below are the owner's, written down so a conversion is verified by running
 * something rather than by remembering. Each one is a pattern that only exists in markup
 * that has NOT been converted, so a clean run means the file no longer contains the old
 * language — not that the screen is perfect. Looking at it at both widths is still the
 * last step, always.
 *
 *   node scripts/ui-audit.cjs                 # every page and its components
 *   node scripts/ui-audit.cjs Turismo         # only files matching "Turismo"
 */
const fs = require('node:fs');
const path = require('node:path');

const RULES = [
  {
    id: 'stacked-label',
    why: 'A field is a row: label in the left column, control on the right (UiField). Never a label stacked above its input.',
    re: /<label[^>]*className="[^"]*text-(xs|sm)[^"]*(text-muted-foreground|font-semibold)[^"]*"[^>]*>\s*\{?t\(/g,
  },
  {
    id: 'legacy-field',
    why: 'Inputs take the field box: 15px/500, padding 10px 14px, the card radius (UiField or filterInputClassName).',
    re: /className="[^"]*\b(bg-surface|bg-background)\b[^"]*\bborder\b[^"]*\brounded-(sm|md|lg)\b[^"]*\b(p-3|px-3\.5|py-2\.5)\b[^"]*"\s*\/?>?\s*$/gm,
  },
  {
    id: 'legacy-button',
    why: 'Every control is the editor pill/chip/round control (ui-pill, ui-chip, ui-control).',
    re: /className="[^"]*\bpx-\d[^"]*\bbg-(cta|accent)\b[^"]*\brounded-(sm|md|lg)\b[^"]*"/g,
  },
  {
    id: 'legacy-section-title',
    why: 'Section and card titles are UiSectionLabel (1.25rem/700 uppercase).',
    re: /<h[234][^>]*className="[^"]*text-(xs|sm|base|lg|xl|2xl)\b[^"]*"/g,
  },
  {
    id: 'hardcoded-colour',
    why: 'Use the theme tokens. Hardcoded palette colours do not follow the light/dark themes.',
    re: /className="[^"]*\b(?:text|bg|border)-(?:zinc|violet|slate|emerald|rose|amber|sky|indigo)-\d{2,3}\b/g,
  },
  {
    id: 'emoji',
    why: 'No emojis in the interface.',
    // Plain arrows (U+2190–U+21FF) are excluded: they appear inside AI prompt text,
    // where they are content rather than interface.
    re: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu,
  },
  {
    id: 'card-in-card',
    why: 'A card never contains another card. Flatten the inner one.',
    re: /className="[^"]*\bui-card\b[^"]*"[\s\S]{0,600}?className="[^"]*\bui-card\b[^"]*"/g,
    // Only reported when the outer one is padded — that is the nesting that actually shows.
    guard: (m) => /ui-card--padded/.test(m),
  },
];

const roots = ['src/pages', 'src/components'];
const filter = process.argv[2];
const files = [];
for (const root of roots) {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx') && !entry.name.includes('.test.')) files.push(full);
    }
  };
  walk(root);
}

let total = 0;
const perFile = [];
for (const file of files) {
  if (filter && !file.toLowerCase().includes(filter.toLowerCase())) continue;
  const source = fs.readFileSync(file, 'utf8');
  const hits = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    const matches = [...source.matchAll(rule.re)].filter((m) => !rule.guard || rule.guard(m[0]));
    if (matches.length) hits.push({ id: rule.id, count: matches.length, why: rule.why });
  }
  if (hits.length) {
    total += hits.reduce((sum, h) => sum + h.count, 0);
    perFile.push({ file, hits });
  }
}

perFile.sort((a, b) => {
  const score = (entry) => entry.hits.reduce((sum, h) => sum + h.count, 0);
  return score(b) - score(a);
});
for (const { file, hits } of perFile) {
  console.log(`\n${file}`);
  for (const hit of hits) console.log(`  ${String(hit.count).padStart(3)}  ${hit.id.padEnd(22)} ${hit.why}`);
}
console.log(`\n${total} finding(s) in ${perFile.length} file(s)${filter ? ` matching "${filter}"` : ''}.`);
console.log('A clean run means the old language is gone. Open the screen at phone and desktop width before calling it done.');
