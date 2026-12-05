import { describe, expect, it } from 'vitest';
import {
  chooseVisibleDestinosPins,
  minAreaForGlobeZoom,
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
  it('asks for large countries far out and opens up as zoom rises', () => {
    expect(minAreaForGlobeZoom(1.5)).toBe(80_000);
    expect(minAreaForGlobeZoom(2.2)).toBe(250_000);
    expect(minAreaForGlobeZoom(2.8)).toBe(500_000);
    expect(minAreaForGlobeZoom(3.5)).toBe(200_000);
    expect(minAreaForGlobeZoom(4.0)).toBe(50_000);
    expect(minAreaForGlobeZoom(5.0)).toBe(10_000);
    expect(minAreaForGlobeZoom(6.0)).toBe(0);
  });
});

describe('chooseVisibleDestinosPins', () => {
  const bounds = {
    contains: ([lng]: [number, number]) => lng >= -80 && lng <= -30,
  };

  it('keeps only in-view capitals that meet the zoom area floor', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('BR', 8_000_000, -47, -15, 100, 100),
        pin('UY', 176_000, -56, -34, 120, 180),
        pin('PT', 92_000, -9, 38, 400, 80), // outside bounds
      ],
      { bounds, zoom: 2.5, activeCode: 'BR' },
    );
    expect([...chosen].sort()).toEqual(['BR']);
  });

  it('always keeps the active country even when small or out of area floor', () => {
    const chosen = chooseVisibleDestinosPins(
      [
        pin('UY', 176_000, -56, -34, 100, 100),
        pin('BR', 8_000_000, -47, -15, 200, 100),
      ],
      { bounds, zoom: 2.0, activeCode: 'UY' },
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
      { bounds, zoom: 3.2, activeCode: 'XX', minGapPx: 56 },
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
      { bounds, zoom: 4.0, activeCode: 'XX' },
    );
    expect(chosen.has('UY')).toBe(true);
    expect(chosen.has('PY')).toBe(true);
  });
});
