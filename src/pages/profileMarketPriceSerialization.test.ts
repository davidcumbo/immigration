import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Postgres `numeric` does not arrive as a JavaScript number.
 *
 * PostgREST serializes it as a JSON *string* ("5000.00") so that values a float
 * cannot hold exactly are never silently rounded. Any render path that treats
 * such a column as a number therefore fails at runtime, not at compile time —
 * the rows are typed `any` here, so tsc has nothing to object to.
 *
 * That is not hypothetical: `market_items.price` (numeric NOT NULL) reached the
 * profile sidebar preview raw, `.toFixed(1)` threw "is not a function" mid-render,
 * and the ErrorBoundary replaced the ENTIRE profile page with "Something went
 * wrong" — over a two-item preview. It stayed invisible until the first active
 * listing existed, because until then the query returned [] and the empty-state
 * branch rendered instead.
 *
 * The convention this locks in is MarketPage's: normalize at the query boundary
 * (`price: Number(...)`), which is why its own dozen .toFixed calls on the same
 * column are safe.
 */
const profileSource = fs.readFileSync(path.join(process.cwd(), 'src/pages/ProfilePage.tsx'), 'utf8');

const marketPreviewQuery = profileSource.slice(
  profileSource.indexOf("from('market_items')"),
  profileSource.indexOf('deleteBookingMutation'),
);

describe('profile market preview — numeric columns are normalized at the query boundary', () => {
  it('selects the price column at all', () => {
    expect(marketPreviewQuery).toContain('price');
  });

  it('converts price to a number before it reaches the render', () => {
    expect(marketPreviewQuery).toMatch(/price:\s*Number\(/);
  });

  it('still formats the preview price, which is what requires the conversion', () => {
    // Paired deliberately: if this assertion is what breaks, the normalization
    // above is no longer load-bearing and can go. If the one above breaks while
    // this still passes, the crash is back.
    //
    // The formatting moved out of this file: the preview now renders the price
    // through <CoinAmount>, which is what calls toFixed. Same requirement, one
    // level down — hence the companion assertion below.
    expect(profileSource).toContain('<CoinAmount value={item.price}');
  });

  it('CoinAmount coerces before formatting, so a numeric string cannot crash a render', () => {
    // The second layer, and the reason this crash class is now structurally
    // hard to reintroduce: every price in the app formats through this one
    // component, and it never trusts its input to already be a number.
    const coinAmountSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/CoinAmount.tsx'),
      'utf8',
    );
    expect(coinAmountSource).toMatch(/Number\(value \?\? 0\)\.toFixed\(/);
  });
});
