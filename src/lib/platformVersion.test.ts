import { describe, expect, it } from 'vitest';
import {
  PLATFORM_NAME,
  PLATFORM_VERSION,
  platformBuildDate,
  platformVersionCopy,
} from './platformVersion';

describe('platformVersion', () => {
  it('exposes the platform release as 1.0.39', () => {
    expect(PLATFORM_NAME).toBe('HIMMIH');
    expect(PLATFORM_VERSION).toBe('1.0.39');
  });

  it('builds a Settings version copy block', () => {
    const copy = platformVersionCopy('en');
    expect(copy.brand).toBe('HIMMIH');
    expect(copy.version).toBe('Version 1.0.39');
    expect(copy.release).toBe('Panfilo runtime stream wait (runtime off)');
    expect(copy.build).toMatch(/^Build /);
    expect(copy.copyright).toMatch(/^© \d{4} HIMMIH$/);
  });

  it('labels product lines on Business and Ads', () => {
    expect(platformVersionCopy('pt', 'Business').brand).toBe('HIMMIH · Business');
    expect(platformVersionCopy('pt', 'Ads').version).toBe('Versão 1.0.39');
    expect(platformVersionCopy('pt').release).toBe('Panfilo runtime stream wait (runtime off)');
  });

  it('formats the build stamp as a date when numeric', () => {
    expect(platformBuildDate()).toMatch(/^(test|\d{4}-\d{2}-\d{2})$/);
  });
});
