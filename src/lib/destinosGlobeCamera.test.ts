import { describe, expect, it } from 'vitest';
import { SHEET_MINI_VH, SHEET_PEEK_VH } from './destinosGlobeSheet';
import {
  GLOBE_OVERVIEW_ZOOM,
  destinosCameraEasing,
  isGlobeOverviewSheet,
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

describe('isGlobeOverviewSheet', () => {
  it('treats mini and free-overview as the space globe', () => {
    expect(isGlobeOverviewSheet(SHEET_MINI_VH)).toBe(true);
    expect(isGlobeOverviewSheet(SHEET_PEEK_VH)).toBe(false);
    expect(isGlobeOverviewSheet(0)).toBe(false);
    expect(isGlobeOverviewSheet(-1)).toBe(true);
    expect(GLOBE_OVERVIEW_ZOOM).toBeLessThan(2.5);
  });
});

describe('destinosCameraEasing', () => {
  it('starts at 0, ends at 1, and eases out (soft settle)', () => {
    expect(destinosCameraEasing(0)).toBe(0);
    expect(destinosCameraEasing(1)).toBe(1);
    expect(destinosCameraEasing(0.5)).toBeGreaterThan(0.5);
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
