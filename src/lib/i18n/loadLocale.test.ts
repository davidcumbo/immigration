// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getLoadedLocale,
  loadLocale,
  resetLocaleCache,
} from './loadLocale';

describe('loadLocale memory + reuse', () => {
  beforeEach(() => {
    resetLocaleCache();
  });

  it('loads a dictionary and reuses the in-memory cache', async () => {
    const first = await loadLocale('en');
    expect(Object.keys(first).length).toBeGreaterThan(3000);
    expect(getLoadedLocale('en')).toBe(first);
    const second = await loadLocale('en');
    expect(second).toBe(first);
  });

  it('keeps at most current + previous languages in memory', async () => {
    await loadLocale('en');
    await loadLocale('pt');
    await loadLocale('fr');
    // After en → pt → fr, only pt (previous) and fr (current) remain.
    expect(getLoadedLocale('fr')).toBeTruthy();
    expect(getLoadedLocale('pt')).toBeTruthy();
    expect(getLoadedLocale('en')).toBeNull();
  });

  it('shares one in-flight request for the same language', async () => {
    const [a, b] = await Promise.all([loadLocale('es'), loadLocale('es')]);
    expect(a).toBe(b);
  });
});
