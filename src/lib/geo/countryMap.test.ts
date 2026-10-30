import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GEO_COUNTRIES } from './countries.generated';
import { loadCountryMap, parseCountryMap } from './countryMap';
import { readSource } from '../../test/readSource';

const DIR = path.join(process.cwd(), 'public/geo/v1/maps');

describe('every ISO country has its map, and none weighs on the platform', () => {
  it('one valid file per code of the platform\'s list, and no other', () => {
    const files = fs.readdirSync(DIR).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, 2)).sort();
    expect(files).toEqual(GEO_COUNTRIES.map((country) => country.code).sort());
    let total = 0;
    for (const country of GEO_COUNTRIES) {
      const raw = fs.readFileSync(path.join(DIR, `${country.code}.json`), 'utf8');
      total += raw.length;
      expect(raw.length, country.code).toBeLessThanOrEqual(32 * 1024);
      const shape = parseCountryMap(JSON.parse(raw));
      expect(shape, country.code).not.toBeNull();
      // The country is there: an outline, or a ring around one too small to see.
      expect(shape!.country.length > 0 || shape!.ring !== null, country.code).toBe(true);
    }
    expect(total / GEO_COUNTRIES.length).toBeLessThan(8 * 1024);
  });

  it('the files are served as an immutable reference, like the cities', () => {
    expect(readSource('public/_headers')).toMatch(/\/geo\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
  });
});

describe('only path data reaches the page', () => {
  it('accepts a well-formed map and refuses anything else', () => {
    expect(parseCountryMap({ v: 1, w: 400, h: 300, land: 'M1 2l3 4z', country: 'M5 6l-1.5 .2z', ring: [10, 20] }))
      .toEqual({ width: 400, height: 300, land: 'M1 2l3 4z', country: 'M5 6l-1.5 .2z', ring: [10, 20] });
    expect(parseCountryMap({ v: 1, w: 400, h: 300, land: '"/><script>alert(1)</script>', country: '' })).toBeNull();
    expect(parseCountryMap({ v: 2, w: 400, h: 300, land: '', country: '' })).toBeNull();
    expect(parseCountryMap({ v: 1, w: -1, h: 300, land: '', country: '' })).toBeNull();
    expect(parseCountryMap(null)).toBeNull();
  });

  it('fetches only /geo/v1/maps/<CODE>.json, for a real code', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ v: 1, w: 400, h: 300, land: '', country: 'M1 1l2 2z' })));
    await loadCountryMap('pt', fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith('/geo/v1/maps/PT.json');
    await expect(loadCountryMap('../x', fetcher as unknown as typeof fetch)).rejects.toThrow('invalid country code');
  });
});
