import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import type { CanvasBackground, CanvasCategoryShard, CanvasManifest } from './types';
import { DEFAULT_POSTER_IDS, defaultPosterId, posterCanvasId } from './defaultPosters';

const PUBLIC = path.join(process.cwd(), 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'canvas/manifest.json'), 'utf8')) as CanvasManifest;
const catalog = new Map<string, CanvasBackground>();
for (const category of manifest.categories) {
  const shard = JSON.parse(fs.readFileSync(path.join(PUBLIC, manifest.shards[category.id]), 'utf8')) as CanvasCategoryShard;
  for (const entry of shard.entries) catalog.set(entry.id, entry);
}
const MAX_PREVIEW_BYTES = 130 * 1024;

describe('the default cartaz pool: only high-quality Canvas photos, light to load', () => {
  it('every photo is in the built catalog, portrait and at least 1080×1350 at the source', () => {
    expect(new Set(DEFAULT_POSTER_IDS).size).toBe(DEFAULT_POSTER_IDS.length);
    expect(DEFAULT_POSTER_IDS.length).toBeGreaterThanOrEqual(12);
    for (const id of DEFAULT_POSTER_IDS) {
      const entry = catalog.get(id);
      expect(entry, id).toBeDefined();
      expect(entry!.height, id).toBeGreaterThan(entry!.width);
      expect(entry!.width, id).toBeGreaterThanOrEqual(1080);
      expect(entry!.height, id).toBeGreaterThanOrEqual(1350);
    }
  });

  it('the file the profile draws (preview, AVIF and WebP) exists and stays small', () => {
    for (const id of DEFAULT_POSTER_IDS) {
      const entry = catalog.get(id)!;
      for (const file of [entry.preview.avif, entry.preview.webp]) {
        const full = path.join(PUBLIC, file);
        expect(fs.existsSync(full), file).toBe(true);
        expect(fs.statSync(full).size, file).toBeLessThanOrEqual(MAX_PREVIEW_BYTES);
      }
    }
  });
});

describe('each profile gets one default, always the same', () => {
  const ids = Array.from({ length: 2000 }, (_, n) => `${n.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`);

  it('the same id lands on the same photo, and the photos are spread over the profiles', () => {
    expect(defaultPosterId(ids[7])).toBe(defaultPosterId(ids[7]));
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(defaultPosterId(id)!, (counts.get(defaultPosterId(id)!) ?? 0) + 1);
    expect(counts.size).toBe(DEFAULT_POSTER_IDS.length);
    const fair = ids.length / DEFAULT_POSTER_IDS.length;
    for (const count of counts.values()) expect(count).toBeGreaterThan(fair * 0.5);
    expect(defaultPosterId(null)).toBeNull();
    expect(defaultPosterId('')).toBeNull();
  });

  it('the member\'s own choice wins: a Canvas photo, or an upload; removing it brings the default back', () => {
    const id = ids[3];
    expect(posterCanvasId({ id, poster_background_id: 'europe-torre-eiffel-noturna', poster_url: null })).toBe('europe-torre-eiffel-noturna');
    expect(posterCanvasId({ id, poster_background_id: null, poster_url: 'https://media.example/cartaz.webp' })).toBeNull();
    expect(posterCanvasId({ id, poster_background_id: '', poster_url: '' })).toBe(defaultPosterId(id));
    expect(posterCanvasId(null)).toBeNull();
  });
});

describe('the profile never repeats the avatar as its cartaz', () => {
  it('draws the chosen photo, the upload or the default — and with none of them, no cartaz at all', () => {
    const page = readSource('src/pages/ProfilePage.tsx');
    expect(page).toContain('useCanvasEntry(posterCanvasId(profile))');
    expect(page).toContain('FEED_CANVAS_TIER');
    expect(page).toContain('backgroundImage={(posterCanvasEntry && resolveCanvasUrl(posterCanvasEntry, FEED_CANVAS_TIER)) || profile.poster_url || null}');
    expect(page).not.toMatch(/backgroundImage=\{[^}]*avatar_url/);
  });

  it('the editor shows the default as the current cartaz, so the member sees what they can change', () => {
    expect(readSource('src/pages/ProfileEditPage.tsx')).toContain('posterCanvasId({ id: user?.id, poster_url: form.poster_url, poster_background_id: form.poster_background_id })');
  });
});
