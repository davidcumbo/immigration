import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GEO_CITIES_BASE, __resetCityCacheForTest, ensureInitial, largestCities, loadCountryCities, normalizeGeoText, searchCities,
} from './cities';

/** Serves the REAL generated files from public/, the way Cloudflare will. */
const fromPublic = vi.fn(async (url: string) => {
  const file = path.join(process.cwd(), 'public', url);
  if (!fs.existsSync(file)) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
});

afterEach(() => {
  __resetCityCacheForTest();
  fromPublic.mockClear();
});

describe('city search over the generated files', () => {
  it('finds Lisboa by its Portuguese name, its English one and a prefix', async () => {
    const pt = await loadCountryCities('PT', fromPublic);
    expect(searchCities(pt, 'lisb', 'pt')[0]).toMatchObject({ id: 2267057, name: 'Lisboa', countryCode: 'PT' });
    expect(searchCities(pt, 'Lisbon', 'pt')[0].id).toBe(2267057);
    expect(searchCities(pt, 'lisb', 'en')[0].name).toBe('Lisbon');
  });

  it('ignores accents and case, and names the region to tell namesakes apart', async () => {
    const pt = await loadCountryCities('PT', fromPublic);
    const evora = searchCities(pt, 'EVORA', 'pt')[0];
    expect(evora.name).toBe('Évora');
    expect(evora.region.length).toBeGreaterThan(0);
  });

  it('puts the biggest place first among those that match', async () => {
    const ao = await loadCountryCities('AO', fromPublic);
    expect(searchCities(ao, 'lu', 'pt')[0].name).toBe('Luanda');
  });

  it('finds New York as "Nova Iorque" for a Portuguese reader', async () => {
    const us = await loadCountryCities('US', fromPublic);
    const hit = searchCities(us, 'nova iorque', 'pt')[0];
    expect(hit).toMatchObject({ id: 5128581, name: 'Nova Iorque' });
  });

  it('reaches a small city of a large country through its letter file, and only that one', async () => {
    const us = await loadCountryCities('US', fromPublic);
    expect(us.more.size).toBeGreaterThan(10);
    // A US place too small for the main file: it is in the "s" letter file.
    const small = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', GEO_CITIES_BASE, 'US', 's.json'), 'utf8')).c[0];
    expect(searchCities(us, small[1], 'en').some((city) => city.id === small[0])).toBe(false);
    expect(await ensureInitial(us, small[1], fromPublic)).toBe(true);
    expect(searchCities(us, small[1], 'en').some((city) => city.id === small[0])).toBe(true);
    expect(fromPublic).toHaveBeenLastCalledWith(`${GEO_CITIES_BASE}/US/s.json`);
    // Asking again downloads nothing.
    fromPublic.mockClear();
    expect(await ensureInitial(us, 'san', fromPublic)).toBe(false);
    expect(fromPublic).not.toHaveBeenCalled();
  });

  it('downloads a country once per tab, and retries after a failure instead of remembering it', async () => {
    await loadCountryCities('PT', fromPublic);
    await loadCountryCities('PT', fromPublic);
    expect(fromPublic).toHaveBeenCalledTimes(1);
    const failing = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    await expect(loadCountryCities('FR', failing)).rejects.toThrow();
    await expect(loadCountryCities('FR', fromPublic)).resolves.toMatchObject({ countryCode: 'FR' });
  });

  it('refuses a code that is not a country code, without a request', async () => {
    await expect(loadCountryCities('../x', fromPublic)).rejects.toThrow();
    expect(fromPublic).not.toHaveBeenCalled();
  });

  it('offers a country\'s biggest cities, in population order and in the reader\'s language, with no query', async () => {
    const pt = await loadCountryCities('PT', fromPublic);
    const biggest = largestCities(pt, 'pt', 5);
    expect(biggest).toHaveLength(5);
    expect(biggest[0]).toMatchObject({ id: 2267057, name: 'Lisboa', countryCode: 'PT' });
    expect(biggest.map((city) => city.name)).toContain('Porto');
    expect(largestCities(pt, 'en', 1)[0].name).toBe('Lisbon');
    expect(largestCities(pt, 'pt').length).toBe(8);
  });

  it('answers nothing for an empty query', async () => {
    const pt = await loadCountryCities('PT', fromPublic);
    expect(searchCities(pt, '  ', 'pt')).toEqual([]);
    expect(normalizeGeoText('São Tomé')).toBe('sao tome');
  });
});
