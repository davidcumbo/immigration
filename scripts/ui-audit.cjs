#!/usr/bin/env node
/**
 * Checks a screen against the reference screen, /profile/edit.
 *
 * The rules are the owner's, written down so a conversion is verified by running
 * something rather than by remembering. They come in two halves:
 *
 *   FORBID   a pattern that only exists in markup that has not been converted.
 *   REQUIRE  something the reference screen has, that a page is therefore missing.
 *
 * A clean run means the markup no longer says the old language and says the new one.
 * It does not mean the screen looks right — open it at phone and desktop width, always.
 *
 *   npm run ui:audit                 # every page and component
 *   npm run ui:audit -- Turismo      # only files matching "Turismo"
 */
const fs = require('node:fs');
const path = require('node:path');

// ── Reading an element's classes ──────────────────────────────────────────────
// Every element's class list wherever it is built: a `className="…"` literal, or
// `className={cn("…", cond && "…")}` / a ternary / a template. The rules below used to
// read the literal form only, so a card written `cn("bg-surface border … rounded-sm",
// className)` — PostCard's own — passed every check as clean while the owner could see it
// was square-cornered. Returns [{ tokens, line }].
function classLists(source) {
  const out = [];
  const re = /className=/g;
  let m;
  while ((m = re.exec(source))) {
    const i = re.lastIndex;
    const open = source[i];
    let raw = '';
    if (open === '"' || open === "'") {
      raw = source.slice(i + 1, source.indexOf(open, i + 1));
    } else if (open === '{') {
      // Balanced-brace scan that ignores braces inside string literals — and inside
      // comments, whose apostrophes ("the bar's") would otherwise open a string and
      // swallow the JSX that follows.
      let depth = 0;
      let quote = null;
      let j = i;
      for (; j < source.length; j++) {
        const c = source[j];
        if (quote) {
          if (c === '\\') j += 1;
          else if (c === quote) quote = null;
          continue;
        }
        if (c === '/' && source[j + 1] === '/') { j = source.indexOf('\n', j); if (j < 0) break; continue; }
        if (c === '/' && source[j + 1] === '*') { j = source.indexOf('*/', j + 2) + 1; if (j < 1) break; continue; }
        if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
        if (c === '{') depth += 1;
        else if (c === '}' && --depth === 0) break;
      }
      // Comments come out first: a line with two apostrophes in it is a phantom string.
      const expr = source.slice(i, j + 1)
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|\s)\/\/[^\n]*/g, '$1');
      raw = [...expr.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)]
        .map((x) => x[1] ?? x[2] ?? x[3] ?? '')
        .join(' ');
    } else continue;
    out.push({ tokens: raw.split(/\s+/).filter(Boolean), line: source.slice(0, m.index).split('\n').length });
  }
  return out;
}

// ── Utilities that can never apply ────────────────────────────────────────────
// surface.css is UNLAYERED; Tailwind v4 puts its utilities in `@layer utilities`. An
// unlayered declaration beats a layered one whatever the specificity or order, so a
// utility that sets a property a `ui-*` class already sets on the same element is dead
// text: `ui-card--flush mb-[14px]` still had margin-bottom 0 (the feed's bar sat on the
// first post), `ui-control border-transparent` still had its border, `ui-card
// rounded-t-[14px]` was square in a portal. Only `!important` utilities get through.
const FAMILY = {
  margin: /^-?m[trblxy]?-/,
  marginBottom: /^-?(?:m|my|mb)-/,
  marginTop: /^-?(?:m|my|mt)-/,
  padding: /^p[trblxy]?-/,
  radius: /^rounded(?:-|$)/,
  border: /^border(?:-|$)(?!collapse|separate|spacing)/,
  background: /^bg-(?!cover$|contain$|center$|top$|bottom$|left$|right$|no-repeat$|repeat|fixed$|local$|scroll$|clip-|origin-|gradient|linear|radial|conic|\[url)/,
  width: /^w-/,
  height: /^h-/,
  size: /^size-/,
  textSize: /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[\d)/,
  textColor: /^text-(?!xs$|sm$|base$|lg$|xl$|[2-9]xl$|\[\d|left$|center$|right$|justify$|start$|end$|wrap$|nowrap$|balance$|pretty$|ellipsis$|clip$)/,
  weight: /^font-(?!sans$|serif$|mono$)/,
  leading: /^leading-/,
  transform: /^(?:uppercase|lowercase|capitalize|normal-case)$/,
};
const SETS = {
  'ui-card--flush': ['marginBottom'],
  'ui-card': ['marginBottom', 'radius', 'border', 'background'],
  'ui-card--padded': ['padding'],
  'ui-control': ['width', 'height', 'size', 'padding', 'radius', 'border', 'background', 'textColor'],
  'ui-pill': ['height', 'padding', 'radius', 'border', 'background', 'textSize', 'textColor', 'weight'],
  'ui-chip': ['height', 'padding', 'radius', 'border', 'background', 'textSize', 'textColor', 'weight'],
  'ui-row-title': ['textSize', 'textColor', 'weight', 'leading'],
  'ui-row-desc': ['marginTop', 'textSize', 'textColor', 'weight', 'leading'],
  'ui-section-label': ['margin', 'textSize', 'textColor', 'weight', 'leading', 'transform'],
  'ui-input': ['padding', 'radius', 'border', 'textSize', 'textColor', 'weight', 'leading'],
  'ui-sheet-head': ['padding', 'border'],
};

// ── What the reference forbids ────────────────────────────────────────────────
const FORBID = [
  {
    id: 'dead-utility',
    why: 'A utility beside a ui-* class that sets the same property is ignored (unlayered CSS beats Tailwind\'s layer). Drop it, or use the ui-* modifier.',
    check: (source) => {
      const detail = [];
      for (const { tokens, line } of classLists(source)) {
        const owners = tokens.filter((t) => SETS[t]);
        if (!owners.length) continue;
        const seen = new Set();
        for (const token of tokens) {
          // `!important` utilities do beat the unlayered rule; a variant prefix
          // (`sm:`, `hover:`) does not save one, so only the base is tested.
          if (token.startsWith('!') || token.endsWith('!')) continue;
          const base = token.slice(token.lastIndexOf(':') + 1);
          for (const owner of owners) {
            if (seen.has(token)) break;
            if (SETS[owner].some((f) => FAMILY[f].test(base))) {
              // `overflow-hidden` is not in the families on purpose: it is redundant, not dead.
              seen.add(token);
              detail.push(`line ${line}: ${owner} + ${token}`);
            }
          }
        }
      }
      return { count: detail.length, detail };
    },
  },
  {
    id: 'legacy-card',
    why: 'A card is `ui-card`: 14px radius, one padding, 14px gap. Any surface + border + corner is one.',
    // Order-independent on purpose. An earlier version spelled out the orders it knew
    // (bg→border→rounded, rounded→border→bg) and missed `bg-surface rounded-sm border`,
    // which is how the accommodation list wrote its cards. The three tokens are what
    // makes a card, not the sequence someone typed them in. It reads every class list —
    // including `cn(…)` ones — not just `className="…"` literals.
    check: (source) => {
      let count = 0;
      for (const { tokens } of classLists(source)) {
        const cls = tokens.join(' ');
        if (!/\bbg-(?:surface|surface-2|background)\b/.test(cls)) continue;
        if (!/\bborder(?![-\w])/.test(cls)) continue;
        if (!/\brounded-(?:sm|md|lg|xl)\b/.test(cls)) continue;
        if (/\bui-(?:card|pill|chip|control|segmented)\b/.test(cls)) continue;
        // A fixed-size box (a checkbox, an icon tile) is not a card.
        if (/\bw-\d+\b/.test(cls) && /\bh-\d+\b/.test(cls)) continue;
        count += 1;
      }
      return count;
    },
  },
  {
    id: 'card-in-card',
    why: 'A card never contains another card. Flatten the inner one.',
    // Two cards close together are usually siblings, not a nest, so proximity is the
    // wrong test. Indentation is the honest one: a card indented deeper than an open
    // card, before that card's own closing tag, is inside it.
    check: (source) => {
      const lines = source.split('\n');
      const open = [];
      let count = 0;
      lines.forEach((line) => {
        const indent = line.search(/\S/);
        if (indent < 0) return;
        while (open.length && indent <= open[open.length - 1]) open.pop();
        if (/className="[^"]*\bui-card\b/.test(line)) {
          if (open.length) count += 1;
          open.push(indent);
        }
      });
      return count;
    },
  },
  {
    id: 'stacked-label',
    why: 'A field is a row: label in the left column, control on the right (UiField). Never stacked.',
    re: /<label[^>]*className="[^"]*text-(xs|sm)[^"]*(text-muted-foreground|font-semibold)[^"]*"[^>]*>\s*\{?t\(/g,
  },
  {
    id: 'legacy-field',
    why: 'An input is the field box: 15px/500, 10px/14px padding, the card radius.',
    re: /className="[^"]*\b(bg-surface|bg-surface-2|bg-background)\b[^"]*\bborder\b[^"]*\brounded-(sm|md|lg)\b[^"]*\b(p-3|p-3\.5|p-2\.5|px-3\.5|py-2\.5)\b[^"]*"/g,
  },
  {
    id: 'legacy-button',
    why: 'Every control is ui-pill / ui-chip / ui-control. Same size on every page.',
    re: /className="[^"]*\bpx-\d[^"]*\bbg-(cta|accent)\b[^"]*\brounded-(sm|md|lg)\b[^"]*"/g,
  },
  {
    id: 'legacy-badge',
    why: 'A status or count badge is a chip (ui-chip ui-chip--sm).',
    re: /className="[^"]*\bpx-[\d.]+\b[^"]*\bpy-[\d.]+\b[^"]*\brounded-(?:sm|md|lg|full)\b[^"]*\btext-(?:xs|\[\d+px\])\b[^"]*\bfont-(?:bold|semibold|extrabold)\b[^"]*"/g,
    guard: (m) => !/\bui-(?:chip|pill|control)\b/.test(m),
  },
  {
    id: 'legacy-tab-track',
    why: 'A two/three-way view switch is the segmented control (ui-segmented), like Avatar|Cartaz.',
    re: /className="[^"]*\b(?:inline-)?flex\b[^"]*\bgap-[\d.]+\b[^"]*\bbg-surface(?:-2)?\b[^"]*\bp-[\d.]+\b[^"]*\brounded-(?:sm|md|lg|full)\b[^"]*"/g,
    guard: (m) => !/ui-segmented/.test(m),
  },
  {
    id: 'fixed-control-height',
    why: 'A control is 38px (pill/round) or 34px (chip); h-8/9/10/11 is a second size.',
    re: /className="[^"]*\bh-(?:8|9|10|11)\b[^"]*\b(?:px-|py-|gap-)[\d.]+[^"]*"/g,
    // A field box already carries the reference's own radius, and a square icon box
    // (w-N h-N) is not a control either.
    guard: (m) => !/\bui-(?:chip|pill|control)\b/.test(m)
      && !/var\(--ui-radius\)/.test(m)
      && !/\bw-(?:8|9|10|11)\b/.test(m),
  },
  {
    id: 'card-owns-padding',
    why: 'A card holds its padding once (`ui-card--padded`). A child with its own p-5/6/7/8 makes a second, uneven inset.',
    re: /className="[^"]*\bui-card\b[^"]*"[\s\S]{0,200}?className="[^"]*\bp-(?:5|6|7|8)\b[^"]*"/g,
    guard: (m) => !/ui-card--padded/.test(m.split('\n')[0]),
  },
  {
    id: 'legacy-section-title',
    why: 'Section and card titles are UiSectionLabel: 1.25rem/700 uppercase, foreground.',
    re: /<h[234][^>]*className="[^"]*text-(xs|sm|base|lg|xl|2xl)\b[^"]*"[^>]*>/g,
    // A heading with an id is a heading in rendered prose (an article's own h2/h3, with
    // an anchor). That is content, and content keeps its own heading levels.
    guard: (m) => !/\bid=\{/.test(m),
  },
  {
    id: 'icon-in-section-title',
    why: 'A section title carries no icon — the reference puts none beside a heading.',
    re: /<h[234][^>]*>\s*(?:\{[^}]*\}\s*)?<[A-Z][A-Za-z0-9]*\s/g,
  },
  {
    id: 'legacy-card-gap',
    why: 'Cards sit 14px apart. A space-y-6/8 stack of cards invents its own rhythm.',
    re: /className="[^"]*\bspace-y-(?:5|6|7|8|10|12)\b[^"]*"[\s\S]{0,300}?\bbg-surface\b[^"]*\bborder\b/g,
  },
  {
    id: 'micro-text',
    why: 'The scale is 15px value, 13px label, 12px hint. Smaller is off the scale.',
    re: /className="[^"]*\btext-\[(?:[0-9]|10|11)(?:\.\d+)?px\]/g,
  },
  {
    id: 'hardcoded-colour',
    why: 'Use the theme tokens; a palette colour does not follow the light/dark themes.',
    re: /className="[^"]*\b(?:text|bg|border)-(?:zinc|violet|slate|emerald|rose|amber|sky|indigo|red|green|blue|yellow|purple|pink|orange|teal|cyan|lime|fuchsia)-\d{2,3}\b/g,
  },
  {
    id: 'emoji',
    // Plain arrows (U+2190–U+21FF) are excluded: they appear inside AI prompt text.
    why: 'No emojis in the interface.',
    re: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu,
  },
  {
    id: 'header-subtitle',
    why: 'The reference bar has no subtitle. Say it in the page, not in the header.',
    re: /<PageHeader[\s\S]{0,400}?\bsubtitle=/g,
  },
];

// ── The reference's own vocabulary, read from its stylesheet ──────────────────
// Every `ui-*` class surface.css defines is part of the language, so nothing in the
// reference can be invisible to this check: add a class there and it appears here.
const VOCABULARY = [...new Set(
  fs.readFileSync(path.join('src', 'components', 'ui', 'surface.css'), 'utf8')
    .match(/\.(ui-[a-z0-9-]+)/g) || [],
)].map((c) => c.slice(1)).sort();

// The ones a page cannot be without, whatever it shows.
const ESSENTIAL = new Set(['ui-bar', 'ui-shell', 'ui-card', 'ui-section-label']);

// ── What the reference has, so a page must have it too ────────────────────────
// Page files only: a component renders inside a page and does not own these.
const REQUIRE = [
  {
    id: 'no-header',
    why: 'Every screen draws the shared bar (PageHeader/UiBar): round control, centred title, round control.',
    has: (s) => /<PageHeader|<UiBar|ui-bar/.test(s),
  },
  {
    id: 'no-shell',
    why: 'The page body sits in `ui-shell` (640px form / 1120px browse), with the 4px→16px gutter.',
    has: (s) => /ui-shell/.test(s),
  },
  {
    id: 'no-section-label',
    why: 'Groups are introduced by UiSectionLabel, the way the editor introduces each of its.',
    has: (s) => /UiSectionLabel|ui-section-label/.test(s),
  },
  {
    id: 'no-card',
    why: 'Content is grouped in UiCard.',
    has: (s) => /<UiCard|ui-card/.test(s),
  },
  {
    id: 'no-shared-control',
    why: 'Controls are the shared ones (ui-pill / ui-chip / ui-control / ui-segmented).',
    has: (s) => /ui-pill|ui-chip|ui-control|ui-segmented/.test(s),
  },
];

// Screens that deliberately do not follow the page shape, each for a stated reason.
const EXEMPT = new Map([
  ['ProfileEditPage.tsx', 'the reference itself'],
  ['ProfilePage.tsx', 'own canvas (contactProfile.css)'],
  ['ShortsPage.tsx', 'full-bleed video player'],
  ['AuthPage.tsx', 'auth screen, headerless by design'],
  ['ResetPassword.tsx', 'auth screen, headerless by design'],
  ['MfaResetPage.tsx', 'auth screen, headerless by design'],
  ['CompleteProfilePage.tsx', 'auth screen, headerless by design'],
  ['DeactivatedPage.tsx', 'auth screen, headerless by design'],
  // Delegates its whole render to CommunityManagementPanel, which draws the real bar
  // (embedded=false, its default) — the REQUIRE check reads the page file's own source
  // text, so a pure pass-through file reads as headerless even though it renders one.
  ['CommunityManagementPage.tsx', 'renders PageHeader via CommunityManagementPanel, not directly'],
]);

const files = [];
for (const root of ['src/pages', 'src/components']) {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      // `.ts` as well as `.tsx`: what a screen SAYS can live in a plain module — the platform
      // menu's labels and tile shapes are menu/menuModel.ts, and an emoji or a hardcoded colour
      // there was invisible to a check that only opened `.tsx`.
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') && !entry.name.includes('.test.')) files.push(full);
    }
  };
  walk(root);
}

const filter = process.argv[2];
// Separators are normalised both sides: on Windows `file` contains "\", so a filter
// typed as "components/BusinessPage" matched nothing and read as a clean run.
const matches = (file) =>
  !filter || file.replace(/\\/g, '/').toLowerCase().includes(filter.replace(/\\/g, '/').toLowerCase());

let total = 0;
let scanned = 0;
const report = [];
for (const file of files) {
  const name = path.basename(file);
  if (!matches(file)) continue;
  scanned += 1;
  if (EXEMPT.has(name)) continue;
  const source = fs.readFileSync(file, 'utf8');
  const hits = [];

  for (const rule of FORBID) {
    if (rule.check) {
      // A check returns a count, or { count, detail } when it can say where.
      const result = rule.check(source);
      const count = typeof result === 'number' ? result : result.count;
      if (count) hits.push({ id: rule.id, count, why: rule.why, detail: result.detail });
      continue;
    }
    rule.re.lastIndex = 0;
    const found = [...source.matchAll(rule.re)].filter((m) => !rule.guard || rule.guard(m[0]));
    // Where, not just how many: a count says a file is wrong, a line says what to open.
    const detail = found.map((m) => `line ${source.slice(0, m.index).split('\n').length}: ${m[0].replace(/\s+/g, ' ').slice(0, 78)}`);
    if (found.length) hits.push({ id: rule.id, count: found.length, why: rule.why, detail });
  }
  // A page owns the page shape; a component does not.
  if (file.includes(`src${path.sep}pages${path.sep}`)) {
    for (const rule of REQUIRE) {
      if (!rule.has(source)) hits.push({ id: rule.id, count: 1, why: rule.why });
    }
  }

  if (hits.length) {
    total += hits.reduce((sum, h) => sum + h.count, 0);
    report.push({ file, hits });
  }
}

report.sort((a, b) => {
  const score = (e) => e.hits.reduce((sum, h) => sum + h.count, 0);
  return score(b) - score(a);
});
// UI_AUDIT_ALL=1 lists every location instead of the first six.
const cap = process.env.UI_AUDIT_ALL ? Infinity : 6;
for (const { file, hits } of report) {
  console.log(`\n${file}`);
  for (const hit of hits) {
    console.log(`  ${String(hit.count).padStart(3)}  ${hit.id.padEnd(22)} ${hit.why}`);
    // Where, for the rules that know: enough to fix it without opening the file to search.
    if (hit.detail) for (const line of hit.detail.slice(0, cap)) console.log(`         ${line}`);
    if (hit.detail && hit.detail.length > cap) console.log(`         … and ${hit.detail.length - cap} more`);
  }
}
// A filter that matches nothing must not read as a clean run. It did once, and a page
// went out reported as converted when the checker had looked at no file at all.
if (filter && scanned === 0) {
  console.error(`\nNo file matched "${filter}". Nothing was checked — this is NOT a clean run.`);
  process.exit(1);
}
console.log(`\n${total} finding(s) in ${report.length} of ${scanned} file(s)${filter ? ` matching "${filter}"` : ''}.`);

// Coverage: which of the reference's vocabulary each page actually speaks. A page
// legitimately skips parts of it (a browse grid has no field rows), so this is a list
// to read rather than a list of errors — but nothing in the reference goes unreported.
if (filter) {
  for (const file of files) {
    if (!matches(file)) continue;
    if (!file.includes(`src${path.sep}pages${path.sep}`)) continue;
    if (EXEMPT.has(path.basename(file))) continue;
    // A component renders the class without the file naming it, so count those too.
    const RENDERS = {
      'ui-bar': /<PageHeader|<UiBar/,
      'ui-shell': /<UiShell/,
      'ui-page': /<UiPage/,
      'ui-card': /<UiCard/,
      'ui-card--padded': /<UiCard[^>]*\bpadded\b/,
      'ui-section-label': /<UiSectionLabel/,
      'ui-field': /<UiField/,
      'ui-field-label': /<UiField/,
      'ui-row': /<UiRow/,
      'ui-row-title': /<UiRow/,
      'ui-row-desc': /<UiRow[^>]*\bdesc=/,
      'ui-chips': /<UiChips/,
      'ui-chip': /<UiChips/,
      'ui-chip--on': /<UiChips/,
      'ui-segmented': /<UiSegmented/,
      'ui-control-spacer': /<PageHeader|<UiBar/,
    };
    const source = fs.readFileSync(file, 'utf8');
    const unused = VOCABULARY.filter((c) => !source.includes(c) && !(RENDERS[c]?.test(source)));
    if (!unused.length) continue;
    console.log(`\n${file} — reference vocabulary not used here:`);
    console.log(`  ${unused.map((c) => (ESSENTIAL.has(c) ? `${c} (REQUIRED)` : c)).join(', ')}`);
  }
}

console.log('\nMarkup only. Open the screen at phone and desktop width before calling it done.');
