import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARKET_CATEGORIES, MARKET_FALLBACK_IMAGE, MARKET_PRESET_IMAGES, isMarketPresetImage } from './vocabulary';

/**
 * The preset covers the listing form offers must be the ones the database accepts: the list lives
 * in `market_preset_images()` (migration 20261008140000) and this file mirrors it. Drift would make
 * the form offer a cover the save refuses with "upload the photo again".
 */
function sqlPresets(): string[] {
  const dir = path.join(process.cwd(), 'supabase/migrations');
  const marker = 'function public.market_preset_images()';
  const file = fs.readdirSync(dir).sort().reverse().find((name) => fs.readFileSync(path.join(dir, name), 'utf8').includes(marker));
  expect(file, 'a migration defining market_preset_images').toBeDefined();
  const sql = fs.readFileSync(path.join(dir, file!), 'utf8');
  const start = sql.indexOf(marker);
  const body = sql.slice(start, sql.indexOf('$$;', start));
  return [...body.matchAll(/'(https:\/\/[^']+)'/g)].map((m) => m[1]);
}

describe('HIMMIH BUY preset covers', () => {
  it('are exactly the database\'s list, in its order', () => {
    expect(MARKET_PRESET_IMAGES.map((p) => p.url)).toEqual(sqlPresets());
  });

  it('are named after real categories and include the fallback picture', () => {
    for (const preset of MARKET_PRESET_IMAGES) expect(MARKET_CATEGORIES.some((c) => c.id === preset.category), preset.category).toBe(true);
    expect(isMarketPresetImage(MARKET_FALLBACK_IMAGE)).toBe(true);
    expect(isMarketPresetImage(`${MARKET_FALLBACK_IMAGE}&x=1`)).toBe(false);
    expect(isMarketPresetImage(null)).toBe(false);
  });
});
