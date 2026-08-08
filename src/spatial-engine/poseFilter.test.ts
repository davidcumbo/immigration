import { describe, it, expect } from 'vitest';
import {
  OneEuroFilter,
  AngleFilter,
  PositionStabilizer,
  HEADING_FILTER_OPTIONS,
  TILT_FILTER_OPTIONS,
  POSITION_TELEPORT_METERS,
} from './poseFilter';
import { projectToScreen, angleDelta, distanceMeters } from './geoMath';

/** Deterministic pseudo-random noise, so these assertions can't flake. */
function makeNoise(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return (s / 2147483648) * 2 - 1; // -1..1
  };
}

const FRAME_MS = 1000 / 60;

describe('OneEuroFilter', () => {
  it('adopts the first sample exactly (no easing in from zero)', () => {
    const f = new OneEuroFilter(HEADING_FILTER_OPTIONS);
    expect(f.filter(123.4, 0)).toBe(123.4);
  });

  it('suppresses jitter on a stationary noisy signal', () => {
    const noise = makeNoise();
    const filter = new OneEuroFilter(HEADING_FILTER_OPTIONS);
    const TRUE_VALUE = 90;

    let rawSpread = 0;
    let filteredSpread = 0;
    let t = 0;
    // Warm up first so we measure steady-state, not the initial adoption.
    for (let i = 0; i < 60; i++, t += FRAME_MS) filter.filter(TRUE_VALUE + noise() * 3, t);
    for (let i = 0; i < 240; i++, t += FRAME_MS) {
      const raw = TRUE_VALUE + noise() * 3; // ±3° — a normal resting compass
      const filtered = filter.filter(raw, t);
      rawSpread = Math.max(rawSpread, Math.abs(raw - TRUE_VALUE));
      filteredSpread = Math.max(filteredSpread, Math.abs(filtered - TRUE_VALUE));
    }

    // The whole point: residual wobble must be a small fraction of the input.
    expect(filteredSpread).toBeLessThan(rawSpread / 4);
    expect(filteredSpread).toBeLessThan(1);
  });

  it('still tracks sustained real motion without runaway lag', () => {
    const filter = new OneEuroFilter(HEADING_FILTER_OPTIONS);
    let t = 0;
    let value = 0;
    let filtered = 0;
    // Pan at 60°/second for one second — a deliberate, brisk turn.
    for (let i = 0; i < 60; i++, t += FRAME_MS) {
      value += 1;
      filtered = filter.filter(value, t);
    }
    // Some lag is inherent and desirable; it must stay small enough that pins
    // sit on their real-world spot rather than trailing visibly behind it.
    expect(Math.abs(value - filtered)).toBeLessThan(8);
  });

  it('converges to a constant input', () => {
    const filter = new OneEuroFilter(TILT_FILTER_OPTIONS);
    let t = 0;
    let out = 0;
    for (let i = 0; i < 300; i++, t += FRAME_MS) out = filter.filter(42, t);
    expect(out).toBeCloseTo(42, 4);
  });

  it('survives duplicate, zero and backwards timestamps', () => {
    const filter = new OneEuroFilter(HEADING_FILTER_OPTIONS);
    filter.filter(10, 1000);
    for (const ts of [1000, 1000, 999, 0, 1000]) {
      const out = filter.filter(10, ts);
      expect(Number.isFinite(out)).toBe(true);
    }
  });

  it('reset() clears state so the next sample is adopted exactly', () => {
    const filter = new OneEuroFilter(HEADING_FILTER_OPTIONS);
    let t = 0;
    for (let i = 0; i < 60; i++, t += FRAME_MS) filter.filter(10, t);
    filter.reset();
    expect(filter.filter(200, t + FRAME_MS)).toBe(200);
  });
});

describe('AngleFilter — the 0/360 seam', () => {
  it('does NOT fling to the opposite side when crossing north', () => {
    const filter = new AngleFilter(HEADING_FILTER_OPTIONS);
    let t = 0;
    // Settle just below north.
    for (let i = 0; i < 60; i++, t += FRAME_MS) filter.update(359, t);

    // Now wobble across the seam, exactly what a compass does facing north.
    for (const raw of [359.5, 0.2, 359.8, 0.5, 0.1, 359.6]) {
      t += FRAME_MS;
      const out = filter.update(raw, t);
      // Naive averaging would land near 180° here — the failure this guards.
      const offset = Math.abs(angleDelta(0, out));
      expect(offset).toBeLessThan(5);
    }
  });

  it('always returns a normalized angle in [0, 360)', () => {
    const filter = new AngleFilter(HEADING_FILTER_OPTIONS);
    let t = 0;
    for (const raw of [10, 350, 5, 355, 180, 0, 359.9]) {
      t += FRAME_MS;
      const out = filter.update(raw, t);
      expect(out).toBeGreaterThanOrEqual(0);
      expect(out).toBeLessThan(360);
    }
  });

  it('tracks a full rotation through the seam without unwinding backwards', () => {
    const filter = new AngleFilter({ minCutoff: 5, beta: 1 });
    let t = 0;
    let out = 0;
    // Rotate 0 -> 350 in 10° steps, twice around.
    for (let turn = 0; turn < 2; turn++) {
      for (let deg = 0; deg < 360; deg += 10) {
        t += FRAME_MS;
        out = filter.update(deg, t);
      }
    }
    // Ends near 350°, having gone forwards the whole way.
    expect(Math.abs(angleDelta(350, out))).toBeLessThan(20);
  });
});

describe('end-to-end: a pin stops shaking on screen', () => {
  // The actual user-visible symptom — "pin cant move, not even shake when
  // moves the camera" — measured the way it is seen: as horizontal travel of
  // the projected pin, in fractions of screen width.
  const observer = { latitude: 38.7223, longitude: -9.1393, altitude: 0 };
  // A pin ~6m north — PLACEMENT_DISTANCE_METERS, the default tap placement.
  const pin = { latitude: 38.72235, longitude: -9.1393, altitude: 0 };
  const PROJECTION = { fovDegrees: 60, maxRenderDistance: 50 };

  function screenTravel(headings: number[]): number {
    let min = Infinity;
    let max = -Infinity;
    for (const heading of headings) {
      const p = projectToScreen({ ...observer, heading, pitch: 0, roll: null, accuracy: null }, pin, PROJECTION);
      min = Math.min(min, p.x);
      max = Math.max(max, p.x);
    }
    return max - min;
  }

  it('cuts on-screen jitter to a small fraction of the unfiltered motion', () => {
    const noise = makeNoise(7);
    const filter = new AngleFilter(HEADING_FILTER_OPTIONS);

    const rawHeadings: number[] = [];
    const filteredHeadings: number[] = [];
    let t = 0;
    for (let i = 0; i < 60; i++, t += FRAME_MS) filter.update(0 + noise() * 3, t); // warm-up
    for (let i = 0; i < 240; i++, t += FRAME_MS) {
      const raw = 0 + noise() * 3; // phone held still, compass wobbling ±3°
      rawHeadings.push(raw);
      filteredHeadings.push(filter.update(raw, t));
    }

    const rawTravel = screenTravel(rawHeadings);
    const filteredTravel = screenTravel(filteredHeadings);

    // Both figures are peak-to-peak travel as a fraction of screen width, over
    // 4 seconds of a phone being held still.
    //
    // Unfiltered: >5% of screen width, and — the part that reads as "shake" —
    // re-randomised at the full 60Hz sensor rate. On a 400px-wide viewport
    // that is a pin visibly buzzing across 20+ pixels.
    expect(rawTravel).toBeGreaterThan(0.05);

    // Filtered: under 2% peak-to-peak, and what remains is slow drift over
    // seconds rather than per-frame jitter — roughly 5px on that same 400px
    // viewport, spread across the whole 4s window. Not perceptible as motion.
    //
    // 2% is the honest bar, not 0%: heading noise cannot be removed entirely
    // without lag that would make pins swim behind the camera during a pan
    // (the sweep behind HEADING_FILTER_OPTIONS quantifies that trade). What
    // matters for "pins must not shake" is the order-of-magnitude reduction
    // asserted below.
    expect(filteredTravel).toBeLessThan(0.02);
    expect(filteredTravel).toBeLessThan(rawTravel / 4);
  });
});

describe('PositionStabilizer', () => {
  const METER_IN_DEG = 1 / 111320;
  const TRUE_LAT = 38.7223;
  const LON = -9.1393;

  it('holds PERFECTLY still while the user is stationary', () => {
    // The property a low-pass filter fundamentally cannot provide: with GPS
    // wander below the reported accuracy, the published position must not move
    // at all — not "move less". Any residual creep rotates a 6m-away pin.
    const noise = makeNoise(3);
    const stabilizer = new PositionStabilizer();
    const first = stabilizer.update(TRUE_LAT, LON, 5, distanceMeters);

    for (let i = 0; i < 200; i++) {
      const out = stabilizer.update(
        TRUE_LAT + noise() * 3 * METER_IN_DEG, // ±3m wander, inside a 5m accuracy
        LON + noise() * 3 * METER_IN_DEG,
        5,
        distanceMeters
      );
      expect(out.latitude).toBe(first.latitude);
      expect(out.longitude).toBe(first.longitude);
    }
  });

  it('adopts the very first fix exactly', () => {
    const stabilizer = new PositionStabilizer();
    const out = stabilizer.update(TRUE_LAT, LON, 5, distanceMeters);
    expect(out.latitude).toBe(TRUE_LAT);
    expect(out.longitude).toBe(LON);
  });

  it('follows a real walk instead of freezing at the origin', () => {
    const stabilizer = new PositionStabilizer();
    stabilizer.update(TRUE_LAT, LON, 5, distanceMeters);
    let out = { latitude: TRUE_LAT, longitude: LON };
    // Walk north at ~1.4 m/s for 40s — each step clears the deadband.
    for (let i = 1; i <= 40; i++) {
      out = stabilizer.update(TRUE_LAT + i * 1.4 * METER_IN_DEG, LON, 5, distanceMeters);
    }
    const travelled = (out.latitude - TRUE_LAT) / METER_IN_DEG;
    // Tracks the walk (some smoothing lag is expected and fine).
    expect(travelled).toBeGreaterThan(40);
  });

  it('adopts a teleport immediately rather than sliding to it', () => {
    const stabilizer = new PositionStabilizer();
    stabilizer.update(TRUE_LAT, LON, 5, distanceMeters);
    const jumpedLat = TRUE_LAT + (POSITION_TELEPORT_METERS + 50) * METER_IN_DEG;
    const out = stabilizer.update(jumpedLat, LON, 5, distanceMeters);
    expect(out.latitude).toBe(jumpedLat);
  });

  it('widens the deadband for a poor-accuracy fix', () => {
    const stabilizer = new PositionStabilizer();
    const first = stabilizer.update(TRUE_LAT, LON, 20, distanceMeters);
    // 10m of wander is real movement at 5m accuracy, but noise at 20m accuracy.
    const out = stabilizer.update(TRUE_LAT + 10 * METER_IN_DEG, LON, 20, distanceMeters);
    expect(out.latitude).toBe(first.latitude);
  });

  it('treats a missing accuracy report as the minimum deadband', () => {
    const stabilizer = new PositionStabilizer();
    const first = stabilizer.update(TRUE_LAT, LON, null, distanceMeters);
    // 1m: inside the floor, ignored.
    expect(stabilizer.update(TRUE_LAT + 1 * METER_IN_DEG, LON, null, distanceMeters).latitude)
      .toBe(first.latitude);
    // 12m: clears it, position moves.
    expect(stabilizer.update(TRUE_LAT + 12 * METER_IN_DEG, LON, null, distanceMeters).latitude)
      .not.toBe(first.latitude);
  });

  it('reset() makes the next fix authoritative again', () => {
    const stabilizer = new PositionStabilizer();
    stabilizer.update(TRUE_LAT, LON, 5, distanceMeters);
    stabilizer.reset();
    const out = stabilizer.update(TRUE_LAT + 1 * METER_IN_DEG, LON, 5, distanceMeters);
    expect(out.latitude).toBe(TRUE_LAT + 1 * METER_IN_DEG);
  });
});
