import { describe, expect, it } from 'vitest';
import {
  sheetBottomPadPx,
  visibleMapPadding,
  zoomForCountryArea,
} from './destinosGlobeCamera';

describe('zoomForCountryArea', () => {
  it('zooms out for large countries and in for small ones', () => {
    expect(zoomForCountryArea(8_000_000)).toBeLessThan(zoomForCountryArea(90_000));
    expect(zoomForCountryArea(50)).toBe(5.25);
    expect(zoomForCountryArea(5_000_000)).toBe(2.55);
  });
});

describe('visibleMapPadding', () => {
  it('pads the bottom by the sheet cover so the country sits in view', () => {
    expect(sheetBottomPadPx(58, 1000)).toBe(580);
    expect(visibleMapPadding(58, 1000, 28)).toEqual({
      top: 28,
      left: 28,
      right: 28,
      bottom: 608,
    });
    expect(visibleMapPadding(0, 1000, 28).bottom).toBe(28);
  });
});
