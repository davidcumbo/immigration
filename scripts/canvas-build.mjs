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
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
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

async function processOne(source, cache, usedIds) {
  const relSrc = path.relative(ROOT, source.abs);
  const bytes = readFileSync(source.abs);
  const sourceHash = shortHash(bytes);
  const id = uniqueId(deterministicId(source.category, source.slug), usedIds);

  const cached = cache[relSrc];
  if (cached && cached.sourceHash === sourceHash && cached.id === id && outputsExist(cached.entry)) {
    return { entry: cached.entry, status: 'unchanged' };
  }

  let metadata;
  try {
    // .rotate() with no args: normalizes EXIF orientation into real pixels, then the
    // orientation tag (and everything else — GPS, camera model, etc.) is dropped
    // because we never call withMetadata() on the output encodes below.
    metadata = await sharp(bytes, { limitInputPixels: MAX_SOURCE_DIMENSION * MAX_SOURCE_DIMENSION }).rotate().metadata();
  } catch (err) {
    errors.push({ file: relSrc, reason: `unreadable/corrupt image: ${err.message}` });
    return { entry: null, status: 'error' };
  }

  if (!metadata.width || !metadata.height) {
    errors.push({ file: relSrc, reason: 'could not determine dimensions' });
    return { entry: null, status: 'error' };
  }

  if (metadata.width < 80 || metadata.height < 80) {
    errors.push({ file: relSrc, reason: `source too small (${metadata.width}x${metadata.height}) for any usable tier` });
    return { entry: null, status: 'error' };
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

  // Luminance on a tiny greyscale sample — cheap, and the only place textTheme is ever
  // computed (never on the client at runtime).
  const { data: greyPixels } = await sharp(bytes, { limitInputPixels: MAX_SOURCE_DIMENSION * MAX_SOURCE_DIMENSION })
    .rotate()
    .resize(32, 32, { fit: 'cover' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { textTheme, overlay } = textThemeFromLuminance(average(greyPixels));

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

  return { entry, status: cached ? 'changed' : 'new', sourceHash };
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

  for (const source of sources) {
    const result = await processOne(source, cache, usedIds);
    if (result.status === 'error') {
      counts.errors++;
      continue;
    }
    entries.push(result.entry);
    counts[result.status]++;
    newCache[path.relative(ROOT, source.abs)] = {
      sourceHash: result.sourceHash ?? cache[path.relative(ROOT, source.abs)]?.sourceHash,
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
  for (const [category, shard] of Object.entries(shards)) {
    const json = JSON.stringify(shard);
    const hash = shortHash(json).slice(0, 8);
    const filename = `${category}.${hash}.json`;
    writeFileSync(path.join(catalogDir, filename), json);
    shardFiles[category] = `canvas/catalog/${filename}`;
  }
  manifest.shards = shardFiles;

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
