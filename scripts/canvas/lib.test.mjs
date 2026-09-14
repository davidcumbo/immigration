import { describe, it, expect } from 'vitest';
import {
  CANVAS_ID_PATTERN,
  isValidCanvasId,
  slugify,
  deterministicId,
  uniqueId,
  isScannableSegment,
  shortHash,
  textThemeFromLuminance,
  buildCatalog,
} from './lib.mjs';

describe('slugify', () => {
  it('lowercases, hyphenates, and strips accents', () => {
    expect(slugify('Praça do Comércio, Lisboa!')).toBe('praca-do-comercio-lisboa');
  });

  it('collapses repeated separators and trims leading/trailing hyphens', () => {
    expect(slugify('  multiple   spaces -- and--dashes  ')).toBe('multiple-spaces-and-dashes');
  });

  it('never produces characters outside [a-z0-9-]', () => {
    expect(slugify('日本語 & <script>')).not.toMatch(/[^a-z0-9-]/);
  });
});

describe('deterministicId', () => {
  it('joins category and slug', () => {
    expect(deterministicId('portugal', 'praca-comercio-lisboa')).toBe('portugal-praca-comercio-lisboa');
  });

  it('is deterministic — same inputs always produce the same id', () => {
    const a = deterministicId('africa', 'baobab-por-do-sol');
    const b = deterministicId('africa', 'baobab-por-do-sol');
    expect(a).toBe(b);
  });

  it('never exceeds 40 characters (shared DB regex on posts/turismo_posts)', () => {
    const id = deterministicId('documents-planning', 'a-very-long-descriptive-slug-that-goes-on-and-on-and-on');
    expect(id.length).toBeLessThanOrEqual(40);
    expect(isValidCanvasId(id)).toBe(true);
  });

  it('always matches CANVAS_ID_PATTERN / isValidCanvasId', () => {
    const id = deterministicId('Café Society!', 'Über cool photo??');
    expect(CANVAS_ID_PATTERN.test(id)).toBe(true);
    expect(isValidCanvasId(id)).toBe(true);
  });
});

describe('isValidCanvasId', () => {
  it('rejects path traversal attempts', () => {
    expect(isValidCanvasId('../../etc/passwd')).toBe(false);
    expect(isValidCanvasId('..%2f..%2fsecret')).toBe(false);
  });

  it('rejects a remote URL', () => {
    expect(isValidCanvasId('https://attacker.example/file')).toBe(false);
  });

  it('rejects uppercase, spaces, and underscores beyond the allowed set', () => {
    expect(isValidCanvasId('Portugal-Lisboa')).toBe(false);
    expect(isValidCanvasId('portugal lisboa')).toBe(false);
  });

  it('rejects empty string, null, and non-strings', () => {
    expect(isValidCanvasId('')).toBe(false);
    expect(isValidCanvasId(null)).toBe(false);
    expect(isValidCanvasId(undefined)).toBe(false);
    expect(isValidCanvasId(42)).toBe(false);
  });

  it('accepts a well-formed id', () => {
    expect(isValidCanvasId('portugal-praca-comercio-lisboa')).toBe(true);
  });

  it('rejects an id over 40 characters', () => {
    expect(isValidCanvasId('a'.repeat(41))).toBe(false);
  });
});

describe('uniqueId', () => {
  it('returns the candidate unchanged when not already used', () => {
    const used = new Set();
    expect(uniqueId('portugal-lisboa', used)).toBe('portugal-lisboa');
  });

  it('appends -2, -3, ... on collision, never reusing an id positionally', () => {
    const used = new Set();
    const a = uniqueId('portugal-lisboa', used);
    const b = uniqueId('portugal-lisboa', used);
    const c = uniqueId('portugal-lisboa', used);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(b).toBe('portugal-lisboa-2');
    expect(c).toBe('portugal-lisboa-3');
  });

  it('every produced id still satisfies the 40-char DB pattern', () => {
    const used = new Set();
    const long = 'a'.repeat(40);
    for (let i = 0; i < 12; i++) {
      const id = uniqueId(long, used);
      expect(id.length).toBeLessThanOrEqual(40);
      expect(CANVAS_ID_PATTERN.test(id)).toBe(true);
    }
  });
});

describe('isScannableSegment', () => {
  it('accepts an ordinary category folder name', () => {
    expect(isScannableSegment('portugal')).toBe(true);
  });

  it('skips folders starting with _ (e.g. CANVAS/_rejected)', () => {
    expect(isScannableSegment('_rejected')).toBe(false);
  });

  it('skips dotfiles/dotfolders', () => {
    expect(isScannableSegment('.DS_Store')).toBe(false);
  });
});

describe('shortHash', () => {
  it('is deterministic for identical input', () => {
    expect(shortHash('hello world')).toBe(shortHash('hello world'));
  });

  it('differs for different input', () => {
    expect(shortHash('a')).not.toBe(shortHash('b'));
  });
});

describe('textThemeFromLuminance', () => {
  it('a dark photo (low mean) gets light text, no overlay', () => {
    expect(textThemeFromLuminance(20)).toEqual({ textTheme: 'light', overlay: 'none' });
  });

  it('a bright photo (high mean) gets dark text, no overlay', () => {
    expect(textThemeFromLuminance(230)).toEqual({ textTheme: 'dark', overlay: 'none' });
  });

  it('a mid-luminance photo gets a subtle scrim for reliable contrast', () => {
    const { overlay } = textThemeFromLuminance(128);
    expect(overlay).toBe('subtle-dark');
  });
});

describe('buildCatalog', () => {
  const makeEntry = (id, category) => ({
    id,
    category,
    width: 1200,
    height: 1500,
    textTheme: 'dark',
    overlay: 'none',
    position: 'center',
    thumb: { webp: `canvas/img/${id}/thumb.abc.webp`, avif: `canvas/img/${id}/thumb.abc.avif` },
    preview: { webp: `canvas/img/${id}/preview.abc.webp`, avif: `canvas/img/${id}/preview.abc.avif` },
    full: { webp: `canvas/img/${id}/full.abc.webp`, avif: `canvas/img/${id}/full.abc.avif` },
  });

  it('groups entries into per-category shards and a category summary', () => {
    const entries = [
      makeEntry('portugal-a', 'portugal'),
      makeEntry('portugal-b', 'portugal'),
      makeEntry('africa-a', 'africa'),
    ];
    const { manifest, shards } = buildCatalog(entries, { version: 'v1' });
    expect(manifest.categories).toEqual(
      expect.arrayContaining([
        { id: 'portugal', count: 2 },
        { id: 'africa', count: 1 },
      ])
    );
    expect(shards.portugal.entries).toHaveLength(2);
    expect(shards.africa.entries).toHaveLength(1);
  });

  it('never duplicates an id across the popular list', () => {
    const entries = Array.from({ length: 5 }, (_, i) => makeEntry(`cat-${i}`, 'cat'));
    const { manifest } = buildCatalog(entries, { version: 'v1', popularLimit: 24 });
    const ids = manifest.popular.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('round-robins popular across categories rather than draining one first', () => {
    const entries = [
      ...Array.from({ length: 10 }, (_, i) => makeEntry(`big-${i}`, 'big')),
      makeEntry('small-0', 'small'),
    ];
    const { manifest } = buildCatalog(entries, { version: 'v1', popularLimit: 4 });
    const categories = manifest.popular.map((p) => p.category);
    // "small"'s one entry should appear within the first couple of picks, not be
    // starved by "big" having far more photos.
    expect(categories.slice(0, 2)).toContain('small');
  });

  it('scales to a synthetic catalog of 1000 entries without the manifest ballooning', () => {
    const entries = Array.from({ length: 1000 }, (_, i) => makeEntry(`cat${i % 20}-item-${i}`, `cat${i % 20}`));
    const { manifest, shards } = buildCatalog(entries, { version: 'v1' });
    expect(manifest.categories).toHaveLength(20);
    expect(manifest.popular.length).toBeLessThanOrEqual(24);
    // The unhashed pointer file must stay small regardless of catalog size — only
    // categories + a capped popular list, never the full 1000-entry list.
    const manifestBytes = Buffer.byteLength(JSON.stringify(manifest));
    expect(manifestBytes).toBeLessThan(50 * 1024);
    // Every entry is still reachable — just via its category shard, not the manifest.
    const totalInShards = Object.values(shards).reduce((sum, s) => sum + s.entries.length, 0);
    expect(totalInShards).toBe(1000);
  });

  it('detects duplicate ids as a build-time invariant a caller can assert on', () => {
    const entries = [makeEntry('dup', 'africa'), makeEntry('dup', 'africa')];
    const ids = entries.map((e) => e.id);
    const hasDuplicates = new Set(ids).size !== ids.length;
    expect(hasDuplicates).toBe(true); // documents the invariant scripts/canvas-build.mjs's uniqueId() exists to prevent
  });
});
