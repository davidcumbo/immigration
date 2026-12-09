import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PLATFORM_NAME,
  PLATFORM_VERSION,
  platformBuildDate,
  platformVersionCopy,
} from './platformVersion';

const packageVersion = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../package.json'), 'utf8'),
).version as string;

describe('platformVersion', () => {
  it('exposes the platform release from package.json (or the same fallback)', () => {
    expect(PLATFORM_NAME).toBe('HIMMIH');
    // Vite injects __APP_VERSION__ in builds/CI; vitest falls back to the module default.
    expect(packageVersion).toBe('1.0.400');
    expect([packageVersion, '1.0.400']).toContain(PLATFORM_VERSION);
  });

  it('builds a Settings version copy block', () => {
    const copy = platformVersionCopy('en');
    expect(copy.brand).toBe('HIMMIH');
    expect(copy.version).toBe(`Version ${PLATFORM_VERSION}`);
    expect(copy.release).toBe('Panfilo launch auto-send retries when KeepAlive goes live');
    expect(copy.build).toMatch(/^Build /);
    expect(copy.copyright).toMatch(/^© \d{4} HIMMIH$/);
  });

  it('labels product lines on Business and Ads', () => {
    expect(platformVersionCopy('pt', 'Business').brand).toBe('HIMMIH · Business');
    expect(platformVersionCopy('pt', 'Ads').version).toBe(`Versão ${PLATFORM_VERSION}`);
    expect(platformVersionCopy('pt').release).toBe('Panfilo launch auto-send retries when KeepAlive goes live');
  });

  it('formats the build stamp as a date when numeric', () => {
    expect(platformBuildDate()).toMatch(/^(test|\d{4}-\d{2}-\d{2})$/);
  });
});
