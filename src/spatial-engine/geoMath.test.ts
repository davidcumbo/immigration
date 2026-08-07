import { describe, it, expect } from 'vitest';
import {
  distanceMeters, bearingDegrees, angleDelta, normalizeAngle,
  projectToScreen, destinationPoint, screenToWorld,
} from './geoMath';
import type { Pose } from './types';

const LISBON = { latitude: 38.7223, longitude: -9.1393 };

function pose(overrides: Partial<Pose> = {}): Pose {
  return {
    latitude: LISBON.latitude,
    longitude: LISBON.longitude,
    altitude: null,
    accuracy: 5,
    heading: 0,
    pitch: 0,
    roll: 0,
    ...overrides,
  };
}

describe('normalizeAngle', () => {
  it('wraps negative and over-360 values into [0, 360)', () => {
    expect(normalizeAngle(-10)).toBeCloseTo(350);
    expect(normalizeAngle(370)).toBeCloseTo(10);
    expect(normalizeAngle(0)).toBe(0);
  });
});

describe('angleDelta', () => {
  it('returns 0 for identical headings', () => {
    expect(angleDelta(90, 90)).toBe(0);
  });
  it('returns the short way around the 0/360 wrap', () => {
    expect(angleDelta(350, 10)).toBeCloseTo(20);
    expect(angleDelta(10, 350)).toBeCloseTo(-20);
  });
});

describe('distanceMeters', () => {
  it('is zero for the same point', () => {
    expect(distanceMeters(LISBON, LISBON)).toBeCloseTo(0, 3);
  });
  it('is symmetric', () => {
    const other = { latitude: 38.7300, longitude: -9.1500 };
    expect(distanceMeters(LISBON, other)).toBeCloseTo(distanceMeters(other, LISBON), 6);
  });
  it('matches a known ~1.1km separation roughly', () => {
    // ~0.01 degrees latitude apart at this latitude is close to 1.1km.
    const north = { latitude: LISBON.latitude + 0.01, longitude: LISBON.longitude };
    expect(distanceMeters(LISBON, north)).toBeGreaterThan(1000);
    expect(distanceMeters(LISBON, north)).toBeLessThan(1200);
  });
});

describe('bearingDegrees', () => {
  it('points due north as ~0', () => {
    const north = { latitude: LISBON.latitude + 0.01, longitude: LISBON.longitude };
    expect(bearingDegrees(LISBON, north)).toBeCloseTo(0, 0);
  });
  it('points due east as ~90', () => {
    const east = { latitude: LISBON.latitude, longitude: LISBON.longitude + 0.01 };
    expect(bearingDegrees(LISBON, east)).toBeCloseTo(90, 0);
  });
  it('points due south as ~180', () => {
    const south = { latitude: LISBON.latitude - 0.01, longitude: LISBON.longitude };
    expect(bearingDegrees(LISBON, south)).toBeCloseTo(180, 0);
  });
});

describe('projectToScreen', () => {
  const north = { latitude: LISBON.latitude + 0.0003, longitude: LISBON.longitude }; // ~33m north

  it('centers a pin directly ahead when heading matches its bearing', () => {
    const result = projectToScreen(pose({ heading: 0 }), north);
    expect(result.visible).toBe(true);
    expect(result.x).toBeCloseTo(0.5, 1);
  });

  it('is not visible when the pin is behind the observer', () => {
    const result = projectToScreen(pose({ heading: 180 }), north);
    expect(result.visible).toBe(false);
  });

  it('is not visible beyond maxRenderDistance', () => {
    const far = { latitude: LISBON.latitude + 1, longitude: LISBON.longitude };
    const result = projectToScreen(pose({ heading: 0 }), far, { maxRenderDistance: 50 });
    expect(result.visible).toBe(false);
    expect(result.distanceMeters).toBeGreaterThan(50);
  });

  it('still shows a pin dropped at the observer\'s own position (0m away)', () => {
    // Regression: a `distance > 0.5` guard here made every pin created at the
    // user's own location permanently invisible.
    const result = projectToScreen(pose({ heading: 0 }), { ...LISBON });
    expect(result.distanceMeters).toBeCloseTo(0, 3);
    expect(result.visible).toBe(true);
  });

  it('shifts off-center as heading diverges from bearing, until it leaves the FOV', () => {
    const centered = projectToScreen(pose({ heading: 0 }), north, { fovDegrees: 60 });
    const offToOneSide = projectToScreen(pose({ heading: 20 }), north, { fovDegrees: 60 });
    expect(offToOneSide.x).not.toBeCloseTo(centered.x, 1);
    expect(offToOneSide.visible).toBe(true);

    const outsideFov = projectToScreen(pose({ heading: 50 }), north, { fovDegrees: 60 });
    expect(outsideFov.visible).toBe(false);
  });
});

describe('destinationPoint', () => {
  it('lands the requested distance away', () => {
    const dest = destinationPoint(LISBON, 90, 25);
    expect(distanceMeters(LISBON, dest)).toBeCloseTo(25, 1);
  });
  it('lands on the requested bearing', () => {
    for (const bearing of [0, 45, 90, 180, 270, 359]) {
      const dest = destinationPoint(LISBON, bearing, 30);
      // Compared as a signed delta, not raw degrees: bearing 0 legitimately
      // comes back as 359.999…, which is the same direction.
      expect(angleDelta(bearing, bearingDegrees(LISBON, dest))).toBeCloseTo(0, 1);
    }
  });
});

describe('screenToWorld', () => {
  // This is the property that makes tap-to-place work: a pin dropped at a
  // tapped point must project back to that exact same point, otherwise it
  // would visibly jump away from the spot the user aimed at.
  it('round-trips through projectToScreen', () => {
    const observer = pose({ heading: 30, pitch: 10, altitude: 0 });
    const opts = { fovDegrees: 60, maxRenderDistance: 50 };

    for (const [x, y] of [[0.5, 0.5], [0.3, 0.7], [0.75, 0.25], [0.5, 0.9]]) {
      const world = screenToWorld(observer, x, y, 8, opts);
      const back = projectToScreen(observer, world, opts);
      expect(back.x).toBeCloseTo(x, 2);
      expect(back.y).toBeCloseTo(y, 2);
      expect(back.visible).toBe(true);
    }
  });

  it('places the point at the requested slant distance', () => {
    const observer = pose({ heading: 0, pitch: 0, altitude: 0 });
    const world = screenToWorld(observer, 0.5, 0.5, 12, { fovDegrees: 60 });
    expect(distanceMeters(observer, world)).toBeCloseTo(12, 0);
  });

  it('puts a tap above the centre line higher than the observer', () => {
    const observer = pose({ heading: 0, pitch: 0, altitude: 0 });
    const high = screenToWorld(observer, 0.5, 0.1, 10, { fovDegrees: 60 });
    const low = screenToWorld(observer, 0.5, 0.9, 10, { fovDegrees: 60 });
    expect(high.altitude!).toBeGreaterThan(0);
    expect(low.altitude!).toBeLessThan(0);
  });
});
