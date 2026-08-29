/**
 * Bundle budget report (Phase 8 §29-30).
 *
 * Warning-based, not a hard gate: this reads the ALREADY-BUILT dist/ output
 * (run after `vite build`, never before it) and reports the numbers a
 * performance budget needs, printing a warning when the critical path is
 * over budget. It does not exit non-zero — an unrealistic budget failing a
 * build outright is exactly what the brief asks this to avoid starting
 * with. Wire a hard threshold in here later, once real numbers over a few
 * deploys show what's actually achievable.
 *
 * NOT part of security:check / prebuild — this is a standalone report a
 * developer (or CI, as a separate optional step) runs after building, not
 * a correctness gate like the security/route/query audits.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const ASSETS = path.join(DIST, 'assets');

/** Phase 8 §29's suggested starting targets — adjust once real numbers accumulate. */
const BUDGETS = {
  criticalJsGzip: 300 * 1024,
  routeChunkGzip: 200 * 1024,
};

function gzipSize(filePath) {
  const contents = fs.readFileSync(filePath);
  return zlib.gzipSync(contents, { level: 9 }).length;
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fail(message) {
  console.error(`[bundle-budget] ${message}`);
  process.exit(1);
}

if (!fs.existsSync(DIST) || !fs.existsSync(ASSETS)) {
  fail('dist/assets not found — run `vite build` (or `npm run build:web`) first.');
}

const indexHtmlPath = path.join(DIST, 'index.html');
if (!fs.existsSync(indexHtmlPath)) {
  fail('dist/index.html not found — run `vite build` first.');
}
const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');

/**
 * The critical path is exactly what index.html references eagerly: the
 * entry script, its modulepreload'd vendor chunks, and the stylesheet — NOT
 * every file matching those extensions in dist/assets, which would include
 * every lazy route chunk too.
 */
function criticalPathAssetPaths() {
  const paths = new Set();
  for (const match of indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    paths.add(match[1]);
  }
  return [...paths];
}

const criticalPaths = criticalPathAssetPaths();
if (criticalPaths.length === 0) {
  fail('No /assets/ references found in dist/index.html — is this a real build output?');
}

const criticalAssets = criticalPaths.map((assetPath) => {
  const absolute = path.join(DIST, assetPath.replace(/^\//, ''));
  if (!fs.existsSync(absolute)) fail(`index.html references ${assetPath}, which does not exist in dist/.`);
  const raw = fs.statSync(absolute).size;
  const gzip = assetPath.endsWith('.js') || assetPath.endsWith('.css') ? gzipSize(absolute) : raw;
  return { path: assetPath, raw, gzip };
});

const criticalJs = criticalAssets.filter((a) => a.path.endsWith('.js'));
const criticalCss = criticalAssets.filter((a) => a.path.endsWith('.css'));
const criticalJsGzipTotal = criticalJs.reduce((sum, a) => sum + a.gzip, 0);
const criticalCssGzipTotal = criticalCss.reduce((sum, a) => sum + a.gzip, 0);

// Every JS file Vite emitted, critical-path or not — the "total JS emitted"
// figure, and where the single largest chunk (almost always a lazy route)
// is identified from.
const allJsFiles = fs.readdirSync(ASSETS).filter((name) => name.endsWith('.js'));
const allChunks = allJsFiles.map((name) => {
  const absolute = path.join(ASSETS, name);
  const raw = fs.statSync(absolute).size;
  return { name, raw, gzip: gzipSize(absolute) };
});
const totalJsRaw = allChunks.reduce((sum, c) => sum + c.raw, 0);
const totalJsGzip = allChunks.reduce((sum, c) => sum + c.gzip, 0);
const largestChunk = allChunks.reduce((max, c) => (c.raw > max.raw ? c : max), allChunks[0]);
const routeChunksOverBudget = allChunks
  .filter((c) => !criticalPaths.some((p) => p.endsWith(c.name)))
  .filter((c) => c.gzip > BUDGETS.routeChunkGzip)
  .sort((a, b) => b.gzip - a.gzip);

console.log('[bundle-budget] Critical path (what index.html loads eagerly):');
for (const asset of criticalAssets) {
  console.log(`  ${asset.path}  raw=${formatKb(asset.raw)}  gzip=${formatKb(asset.gzip)}`);
}
console.log(`  TOTAL JS gzip:  ${formatKb(criticalJsGzipTotal)}  (budget: ${formatKb(BUDGETS.criticalJsGzip)})`);
console.log(`  TOTAL CSS gzip: ${formatKb(criticalCssGzipTotal)}`);
console.log('');
console.log(`[bundle-budget] Total JS emitted: ${allChunks.length} chunks, ${formatKb(totalJsRaw)} raw / ${formatKb(totalJsGzip)} gzip`);
console.log(`[bundle-budget] Largest chunk: ${largestChunk.name} (${formatKb(largestChunk.raw)} raw / ${formatKb(largestChunk.gzip)} gzip)`);

if (criticalJsGzipTotal > BUDGETS.criticalJsGzip) {
  console.warn(
    `\n[bundle-budget] WARNING: critical-path JS is ${formatKb(criticalJsGzipTotal)} gzip, `
    + `over the ${formatKb(BUDGETS.criticalJsGzip)} target by ${formatKb(criticalJsGzipTotal - BUDGETS.criticalJsGzip)}.`
  );
}
if (routeChunksOverBudget.length > 0) {
  console.warn(`\n[bundle-budget] WARNING: ${routeChunksOverBudget.length} route chunk(s) over the ${formatKb(BUDGETS.routeChunkGzip)} per-route target:`);
  for (const chunk of routeChunksOverBudget) {
    console.warn(`  ${chunk.name}  gzip=${formatKb(chunk.gzip)}`);
  }
  console.warn('  (Expected for genuinely heavy, rarely-visited features — maps/charts/PDF/admin. Not a failure.)');
}

// Warning-based by design (see module docstring) — never a non-zero exit for
// being over budget, only for a missing/invalid dist/.
process.exit(0);
