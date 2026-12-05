import { describe, expect, it } from 'vitest';
import {
  chooseVisibleDestinosPins,
  isFacingGlobeCamera,
  maxPinsForZoom,
  minAreaForGlobeZoom,
  pinMinGapForZoom,
  type DestinosPinCandidate,
} from './destinosGlobePins';

function pin(
  code: string,
  area: number,
  lng: number,
  lat: number,
  x: number,
  y: number,
): DestinosPinCandidate {
  return { code, area, lngLat: [lng, lat], screen: { x, y } };
}

describe('minAreaForGlobeZoom', () => {
  it('asks for continent-scale countries far out and opens up as zoom rises', () => {
    expect(minAreaForGlobeZoom(1.5)).toBe(2_000_000);
    expect(minAreaForGlobeZoom(2.2)).toBe(1_000_000);
    expect(minAreaForGlobeZoom(2.8)).toBe(450_000);
    expect(minAreaForGlobeZoom(3.5)).toBe(180_000);
    expect(minAreaForGlobeZoom(4.0)).toBe(50_000);
    expect(minAreaForGlobeZoom(5.0)).toBe(12_000);
    expect(minAreaForGlobeZoom(6.0)).toBe(0);
  });
});

describe('pinMinGapForZoom / maxPinsForZoom', () => {
  it('widens the gap and caps count at low zoom', () => {
    expect(pinMinGapForZoom(1.5)).toBeGreaterThan(pinMinGapForZoom(4.5));
    expect(maxPinsForZoom(1.5)).toBeLessThan(maxPinsForZoom(4.5));
    expect(maxPinsForZoom(1.5)).toBeLessThanOrEqual(8);
  });
});

describe('isFacingGlobeCamera', () => {
  it('keeps the front hemisphere and drops the far side', () => {
    expect(isFacingGlobeCamera({ lng: 20, lat: 0 }, [20, 0])).toBe(true);
    expect(isFacingGlobeCamera({ lng: 20, lat: 0 }, [-160, 0])).toBe(false);
  });
});

describe('chooseVisibleDestinosPins', () => {
  const bounds = {
    contains: ([lng]: [number, number]) => lng >= -80 && lng <= -30,
  };
  const viewport = { left: 0, top: 0, right: 400, bottom: 500 };

  it('keeps only in-view capitals that meet the zoom area floor', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('BR', 8_000_000, -47, -15, 100, 100),
        pin('UY', 176_000, -56, -34, 120, 180),
        pin('PT', 92_000, -9, 38, 400, 80), // outside bounds
      ],
      { bounds, zoom: 2.2, activeCode: 'BR', viewport },
    );
    expect([...chosen].sort()).toEqual(['BR']);
  });

  it('always keeps the active country even when small or out of area floor', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('UY', 176_000, -56, -34, 100, 100),
        pin('BR', 8_000_000, -47, -15, 280, 100), // far enough for overview gap
      ],
      { bounds, zoom: 1.5, activeCode: 'UY', viewport },
    );
    expect(chosen.has('UY')).toBe(true);
    expect(chosen.has('BR')).toBe(true);
  });

  it('drops a smaller neighbour that would stack on screen', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('BR', 8_000_000, -47, -15, 100, 100),
        pin('AR', 2_780_000, -58, -34, 108, 108),
        pin('CL', 756_000, -70, -33, 250, 120),
      ],
      { bounds, zoom: 3.2, activeCode: 'XX', minGapPx: 72, viewport },
    );
    expect(chosen.has('BR')).toBe(true);
    expect(chosen.has('AR')).toBe(false);
    expect(chosen.has('CL')).toBe(true);
  });

  it('lets smaller countries in once zoomed close enough', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('UY', 176_000, -56, -34, 100, 100),
        pin('PY', 406_000, -57, -25, 200, 100),
      ],
      { bounds, zoom: 4.0, activeCode: 'XX', viewport },
    );
    expect(chosen.has('UY')).toBe(true);
    expect(chosen.has('PY')).toBe(true);
  });

  it('drops pins outside the visible viewport (under sheet / status bar ghosts)', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('BR', 8_000_000, -47, -15, 100, 100),
        pin('AR', 2_780_000, -58, -34, 100, 600), // below sheet
        pin('PE', 1_285_000, -77, -12, 100, -40), // above canvas
      ],
      {
        bounds: { contains: () => true },
        zoom: 2.2,
        activeCode: 'XX',
        viewport: { left: 0, top: 0, right: 400, bottom: 300 },
      },
    );
    expect([...chosen]).toEqual(['BR']);
  });

  it('respects the max pin cap at overview zoom', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      pin(`C${i}`, 3_000_000 - i * 10_000, -50, -10, 40 + i * 120, 80),
    );
    const chosen = chooseVisibleDestinosPins(many, {
      bounds: { contains: () => true },
      zoom: 1.5,
      activeCode: 'XX',
      viewport,
      maxPins: 8,
      minGapPx: 40,
    });
    expect(chosen.size).toBeLessThanOrEqual(8);
  });
});
