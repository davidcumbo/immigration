/**
 * Integration test: runs the REAL scripts/canvas-build.mjs (not a mock) against a
 * small synthetic /CANVAS fixture in an isolated temp directory, and asserts on its
 * actual filesystem output. Spawned as a child process with `cwd` set to the temp
 * dir — the script resolves CANVAS/public/scripts relative to process.cwd(), and its
 * own `import './canvas/lib.mjs'` resolves relative to the script's own file URL
 * regardless of cwd, so this exercises the real, unmodified pipeline.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const SCRIPT = path.resolve(process.cwd(), 'scripts/canvas-build.mjs');

let workdir;

beforeAll(async () => {
  workdir = mkdtempSync(path.join(tmpdir(), 'canvas-build-test-'));
  mkdirSync(path.join(workdir, 'CANVAS', 'portugal'), { recursive: true });
  mkdirSync(path.join(workdir, 'CANVAS', 'africa'), { recursive: true });
  mkdirSync(path.join(workdir, 'CANVAS', '_rejected', 'watermark'), { recursive: true });
  mkdirSync(path.join(workdir, 'scripts'), { recursive: true });

  // A normal, processable photo-ish image.
  await sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 30, g: 40, b: 90 } } })
    .jpeg()
    .toFile(path.join(workdir, 'CANVAS', 'portugal', 'lisboa-noite.jpg'));

  // A bright one, to exercise the "dark" textTheme branch.
  await sharp({ create: { width: 900, height: 700, channels: 3, background: { r: 240, g: 235, b: 220 } } })
    .png()
    .toFile(path.join(workdir, 'CANVAS', 'africa', 'deserto-claro.png'));

  // A file the scanner must SKIP: inside a folder that starts with "_".
  await sharp({ create: { width: 500, height: 500, channels: 3, background: { r: 0, g: 0, b: 0 } } })
    .jpeg()
    .toFile(path.join(workdir, 'CANVAS', '_rejected', 'watermark', 'should-not-appear.jpg'));

  // A genuinely corrupt "image" — must be reported, not crash the whole build.
  writeFileSync(path.join(workdir, 'CANVAS', 'portugal', 'corrupt.jpg'), Buffer.from('not a real jpeg'));

  // A file with an unsupported extension.
  writeFileSync(path.join(workdir, 'CANVAS', 'portugal', 'notes.txt'), 'not an image at all');
}, 30000);

afterAll(() => {
  if (workdir) rmSync(workdir, { recursive: true, force: true });
});

function runBuild(args = []) {
  return execFileSync('node', [SCRIPT, ...args], { cwd: workdir, encoding: 'utf8' });
}

describe('canvas-build.mjs (real pipeline, synthetic fixture)', () => {
  it('processes the valid images and reports the corrupt one without failing the build', () => {
    const output = runBuild(['--clean']);
    expect(output).toContain('Canvas Build Complete');
    expect(output).toContain('New: 2');
    expect(output).toContain('Errors: 1');
    expect(output).toMatch(/corrupt\.jpg: unreadable\/corrupt image/);
  });

  it('never processes files under an _-prefixed folder', () => {
    const manifest = JSON.parse(readFileSync(path.join(workdir, 'public/canvas/manifest.json'), 'utf8'));
    const allIds = manifest.popular.map((p) => p.id);
    expect(allIds.some((id) => id.includes('watermark') || id.includes('should-not-appear'))).toBe(false);
    expect(existsSync(path.join(workdir, 'public/canvas/img'))).toBe(true);
  });

  it('generates AVIF and WebP for all three tiers, for every accepted image', () => {
    const manifest = JSON.parse(readFileSync(path.join(workdir, 'public/canvas/manifest.json'), 'utf8'));
    const portugalShardPath = manifest.shards.portugal;
    const shard = JSON.parse(readFileSync(path.join(workdir, 'public', portugalShardPath), 'utf8'));
    expect(shard.entries).toHaveLength(1);
    const entry = shard.entries[0];
    for (const tier of ['thumb', 'preview', 'full']) {
      for (const format of ['avif', 'webp']) {
        const filePath = path.join(workdir, 'public', entry[tier][format]);
        expect(existsSync(filePath)).toBe(true);
        expect(readFileSync(filePath).length).toBeGreaterThan(0);
      }
    }
  });

  it('produces deterministic, DB-safe ids (category-slug, matching ^[a-z0-9-]{1,40}$)', () => {
    const manifest = JSON.parse(readFileSync(path.join(workdir, 'public/canvas/manifest.json'), 'utf8'));
    const portugalShard = JSON.parse(readFileSync(path.join(workdir, 'public', manifest.shards.portugal), 'utf8'));
    expect(portugalShard.entries[0].id).toBe('portugal-lisboa-noite');
    expect(portugalShard.entries[0].id).toMatch(/^[a-z0-9-]{1,40}$/);
  });

  it('assigns textTheme from real build-time luminance analysis, not a guess', () => {
    const manifest = JSON.parse(readFileSync(path.join(workdir, 'public/canvas/manifest.json'), 'utf8'));
    const africaShard = JSON.parse(readFileSync(path.join(workdir, 'public', manifest.shards.africa), 'utf8'));
    const dark = africaShard.entries.find((e) => e.id === 'africa-deserto-claro');
    // Background was a bright, near-white fill -> dark text theme.
    expect(dark.textTheme).toBe('dark');
  });

  it('keeps the manifest small and well under the ~50KB budget', () => {
    const manifestPath = path.join(workdir, 'public/canvas/manifest.json');
    const bytes = readFileSync(manifestPath).length;
    expect(bytes).toBeLessThan(50 * 1024);
  });

  it('is incremental: a second run with no source changes reprocesses nothing', () => {
    const output = runBuild([]);
    expect(output).toContain('New: 0');
    expect(output).toContain('Changed: 0');
    expect(output).toContain('Unchanged: 2');
  });

  it('reprocesses only a genuinely changed source on the next incremental run', async () => {
    await sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 10, g: 10, b: 10 } } })
      .jpeg()
      .toFile(path.join(workdir, 'CANVAS', 'portugal', 'lisboa-noite.jpg'));
    const output = runBuild([]);
    expect(output).toContain('New: 0');
    expect(output).toContain('Changed: 1');
    expect(output).toContain('Unchanged: 1');
  });

  it('--clean ignores the incremental cache and reprocesses everything', () => {
    const output = runBuild(['--clean']);
    expect(output).toContain('New: 2');
  });
});
