/**
 * Canvas build pipeline: CANVAS/<category>/<slug>.<ext> -> public/canvas/**
 *
 * Scans the source photo library, generates AVIF+WebP responsive variants (thumb/
 * preview/full) with content-hashed filenames, and writes a small static catalog
 * (manifest.json + one shard per category). The browser never queries a database to
 * discover backgrounds — it only ever fetches these static, CDN-cacheable files.
 *
 * Usage:
 *   node scripts/canvas-build.mjs          # incremental (skips unchanged sources)
 *   node scripts/canvas-build.mjs --clean  # full rebuild, ignores the cache
 *
 * Modeled on the existing build-covers.mjs (same Sharp/lanczos3 conventions) but
 * generalized: recursive category discovery instead of a hand-typed catalogue, real
 * incremental caching, AVIF, three size tiers, and build-time textTheme analysis.
 */
import sharp from 'sharp';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  deterministicId,
  isScannableSegment,
  shortHash,
  textThemeFromLuminance,
  TIERS,
  uniqueId,
  buildCatalog,
} from './canvas/lib.mjs';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'CANVAS');
const OUT = path.join(ROOT, 'public', 'canvas');
const CACHE_PATH = path.join(ROOT, 'scripts', '.canvas-build-cache.json');
const SUPPORTED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);
const MAX_SOURCE_DIMENSION = 12000; // guards against decompression-bomb-style inputs

const clean = process.argv.includes('--clean');

function loadCache() {
  if (clean || !existsSync(CACHE_PATH)) return {};
  try {
    return JSON.parse(readFileSync(CACHE_PATH, 'utf8'));
  } catch {
    return {};
  }
}

async function scanSources(dir, category = null) {
  const out = [];
  let dirents;
  try {
    dirents = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const dirent of dirents) {
    if (!isScannableSegment(dirent.name)) continue;
    const abs = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      // Top-level folder under CANVAS/ is the category; anything nested deeper stays
      // in that same category (e.g. CANVAS/portugal/lisboa/x.jpg -> category "portugal").
      out.push(...(await scanSources(abs, category ?? dirent.name)));
    } else if (dirent.isFile()) {
      const ext = path.extname(dirent.name).toLowerCase();
      if (!SUPPORTED_EXT.has(ext) && ext !== '.svg') continue;
      if (ext === '.svg') {
        errors.push({ file: path.relative(ROOT, abs), reason: 'SVG is not accepted into the photographic pipeline' });
        continue;
      }
      if (!category) continue; // a file directly in CANVAS/ with no category folder is skipped, not guessed
      out.push({ abs, category, slug: path.basename(dirent.name, ext), ext });
    }
  }
  return out;
}

const errors = [];

/** Encode concurrency — Sharp is CPU-bound; 4 keeps Windows responsive while cutting wall time. */
const ENCODE_CONCURRENCY = Number(process.env.CANVAS_ENCODE_CONCURRENCY || 4);

/** Reuse an existing public/canvas/img/<id>/ folder (all six variants) without re-encoding. */
function entryFromExistingOutputs(id, source, metadata, textTheme, overlay) {
  const outDir = path.join(OUT, 'img', id);
  if (!existsSync(outDir)) return null;
  let files;
  try {
    files = readdirSync(outDir);
  } catch {
    return null;
  }
  const variants = {};
  for (const tierName of Object.keys(TIERS)) {
    const webp = files.find((f) => f.startsWith(`${tierName}.`) && f.endsWith('.webp'));
    const avif = files.find((f) => f.startsWith(`${tierName}.`) && f.endsWith('.avif'));
    if (!webp || !avif) return null;
    variants[tierName] = {
      webp: `canvas/img/${id}/${webp}`,
      avif: `canvas/img/${id}/${avif}`,
    };
  }
  return {
    id,
    category: source.category,
    width: metadata.width,
    height: metadata.height,
    textTheme,
    overlay,
    position: 'center',
    thumb: variants.thumb,
    preview: variants.preview,
    full: variants.full,
  };
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => run());
  await Promise.all(runners);
  return results;
}

async function processOne(source, cache, id) {
  const relSrc = path.relative(ROOT, source.abs);
  const bytes = readFileSync(source.abs);
  const sourceHash = shortHash(bytes);

  const cached = cache[relSrc];
  if (cached && cached.sourceHash === sourceHash && cached.id === id && outputsExist(cached.entry)) {
    return { entry: cached.entry, status: 'unchanged', sourceHash, relSrc, id };
  }

  let metadata;
  try {
    // .rotate() with no args: normalizes EXIF orientation into real pixels, then the
    // orientation tag (and everything else — GPS, camera model, etc.) is dropped
    // because we never call withMetadata() on the output encodes below.
    metadata = await sharp(bytes, { limitInputPixels: MAX_SOURCE_DIMENSION * MAX_SOURCE_DIMENSION }).rotate().metadata();
  } catch (err) {
    errors.push({ file: relSrc, reason: `unreadable/corrupt image: ${err.message}` });
    return { entry: null, status: 'error', sourceHash, relSrc, id };
  }

  if (!metadata.width || !metadata.height) {
    errors.push({ file: relSrc, reason: 'could not determine dimensions' });
    return { entry: null, status: 'error', sourceHash, relSrc, id };
  }

  if (metadata.width < 80 || metadata.height < 80) {
    errors.push({ file: relSrc, reason: `source too small (${metadata.width}x${metadata.height}) for any usable tier` });
    return { entry: null, status: 'error', sourceHash, relSrc, id };
  }

  // Luminance sample — needed for both reuse and encode paths.
  const { data: greyPixels } = await sharp(bytes, { limitInputPixels: MAX_SOURCE_DIMENSION * MAX_SOURCE_DIMENSION })
    .rotate()
    .resize(32, 32, { fit: 'cover' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { textTheme, overlay } = textThemeFromLuminance(average(greyPixels));

  // After a killed run there is no cache file, but finished img/<id>/ folders are still valid —
  // reuse them so we only encode what is still missing. When the cache knows the source changed,
  // those folders are stale and must be re-encoded (never reported as unchanged).
  const reused = entryFromExistingOutputs(id, source, metadata, textTheme, overlay);
  if (reused && !(cached && cached.sourceHash !== sourceHash)) {
    return { entry: reused, status: 'unchanged', sourceHash, relSrc, id };
  }

  const outDir = path.join(OUT, 'img', id);
  mkdirSync(outDir, { recursive: true });

  const variants = {};
  for (const [tierName, tier] of Object.entries(TIERS)) {
    const resized = sharp(bytes, { limitInputPixels: MAX_SOURCE_DIMENSION * MAX_SOURCE_DIMENSION })
      .rotate()
      .resize({
        width: tier.longEdge,
        height: tier.longEdge,
        fit: 'inside',
        withoutEnlargement: true,
      });

    const webpBuf = await resized.clone().webp(tier.webp).toBuffer();
    const avifBuf = await resized.clone().avif(tier.avif).toBuffer();
    const webpHash = shortHash(webpBuf).slice(0, 8);
    const avifHash = shortHash(avifBuf).slice(0, 8);
    const webpName = `${tierName}.${webpHash}.webp`;
    const avifName = `${tierName}.${avifHash}.avif`;
    writeFileSync(path.join(outDir, webpName), webpBuf);
    writeFileSync(path.join(outDir, avifName), avifBuf);
    variants[tierName] = {
      webp: `canvas/img/${id}/${webpName}`,
      avif: `canvas/img/${id}/${avifName}`,
    };
  }

  const entry = {
    id,
    category: source.category,
    width: metadata.width,
    height: metadata.height,
    textTheme,
    overlay,
    position: 'center',
    thumb: variants.thumb,
    preview: variants.preview,
    full: variants.full,
  };

  return { entry, status: cached ? 'changed' : 'new', sourceHash, relSrc, id };
}

function average(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  return sum / buf.length;
}

function outputsExist(entry) {
  if (!entry) return false;
  for (const tier of ['thumb', 'preview', 'full']) {
    for (const fmt of ['webp', 'avif']) {
      if (!existsSync(path.join(ROOT, 'public', entry[tier][fmt]))) return false;
    }
  }
  return true;
}

async function main() {
  if (clean) {
    rmSync(OUT, { recursive: true, force: true });
  }
  mkdirSync(OUT, { recursive: true });

  const sources = await scanSources(SRC);
  const cache = loadCache();
  const usedIds = new Set();
  const newCache = {};
  const entries = [];
  const counts = { new: 0, changed: 0, unchanged: 0, errors: 0 };

  // Claim ids first (order-stable, uniqueId is sync) so encodes can run in parallel.
  const planned = sources.map((source) => ({
    source,
    id: uniqueId(deterministicId(source.category, source.slug), usedIds),
  }));

  console.log(`Encoding ${planned.length} sources (concurrency ${ENCODE_CONCURRENCY})…`);
  let done = 0;
  const results = await mapPool(planned, ENCODE_CONCURRENCY, async ({ source, id }) => {
    const result = await processOne(source, cache, id);
    done++;
    if (done % 25 === 0 || done === planned.length) {
      console.log(`  … ${done}/${planned.length}`);
    }
    return result;
  });

  for (const result of results) {
    if (result.status === 'error') {
      counts.errors++;
      continue;
    }
    entries.push(result.entry);
    counts[result.status]++;
    newCache[result.relSrc] = {
      sourceHash: result.sourceHash ?? cache[result.relSrc]?.sourceHash,
      id: result.entry.id,
      entry: result.entry,
    };
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));
  const version = shortHash(JSON.stringify(entries));
  const { manifest, shards } = buildCatalog(entries, { version });

  const catalogDir = path.join(OUT, 'catalog');
  mkdirSync(catalogDir, { recursive: true });
  const shardFiles = {};
  const keptShards = new Set();
  for (const [category, shard] of Object.entries(shards)) {
    const json = JSON.stringify(shard);
    const hash = shortHash(json).slice(0, 8);
    const filename = `${category}.${hash}.json`;
    writeFileSync(path.join(catalogDir, filename), json);
    shardFiles[category] = `canvas/catalog/${filename}`;
    keptShards.add(filename);
  }
  manifest.shards = shardFiles;

  // Drop previous hashed shards so Pages/Git do not keep stale category JSON forever.
  for (const filename of readdirSync(catalogDir)) {
    if (!filename.endsWith('.json') || keptShards.has(filename)) continue;
    rmSync(path.join(catalogDir, filename), { force: true });
  }

  const manifestJson = JSON.stringify(manifest);
  writeFileSync(path.join(OUT, 'manifest.json'), manifestJson);
  writeFileSync(CACHE_PATH, JSON.stringify(newCache));

  const manifestKb = (Buffer.byteLength(manifestJson) / 1024).toFixed(1);
  console.log('Canvas Build Complete');
  console.log('---------------------');
  console.log(`Sources scanned: ${sources.length}`);
  console.log(`New: ${counts.new}`);
  console.log(`Changed: ${counts.changed}`);
  console.log(`Unchanged: ${counts.unchanged}`);
  console.log(`Errors: ${counts.errors}`);
  console.log('');
  console.log(`Generated ${entries.length} backgrounds across ${manifest.categories.length} categories.`);
  console.log(`Manifest version: ${version} (${manifestKb} KB)`);
  if (errors.length) {
    console.log('');
    console.log('Errors:');
    for (const e of errors) console.log(`  ${e.file}: ${e.reason}`);
  }
  if (counts.errors > 0) process.exitCode = 0; // per-file errors are reported, not fatal to the whole build
}

main().catch((err) => {
  console.error('[canvas-build] fatal:', err);
  process.exitCode = 1;
});
