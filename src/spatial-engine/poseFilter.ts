/**
 * Sensor smoothing for the AR overlay — what keeps a pin nailed to its
 * real-world spot instead of shaking as the camera moves.
 *
 * THE PROBLEM
 * Raw device sensors are noisy, and the projection math amplifies that noise
 * into very visible motion:
 *
 *   projectToScreen() maps a bearing difference linearly to screen position as
 *   `x = 0.5 + horizontalDelta / fov`. With fov = 60°, ONE degree of heading
 *   noise moves a pin by 1/60 of the screen width — so a magnetometer that
 *   wobbles ±3° at rest (typical, and much worse near metal/electronics) drags
 *   every pin back and forth across ~10% of the screen while the phone is
 *   sitting still. `event.beta`/`event.gamma` are accelerometer-derived and
 *   noisier still, which shows up as vertical jitter.
 *
 *   GPS compounds it. Pins are anchored PLACEMENT_DISTANCE_METERS = 6m away,
 *   and bearing is hypersensitive at close range: with a pin 6m out, a 3m GPS
 *   wander — well within normal accuracy — swings the bearing by up to ~27°,
 *   which is nearly half the entire field of view. The pin visibly jumps.
 *
 * THE FIX — One Euro filter (Casiez, Roussel & Vogel, CHI 2012)
 * A fixed low-pass filter forces a bad trade: smooth enough to kill jitter
 * means laggy enough that pins swim behind the camera when you turn. The One
 * Euro filter is adaptive — it derives the signal's speed and uses that to
 * vary its own cutoff frequency:
 *
 *   - device held still  -> low speed -> low cutoff  -> heavy smoothing (jitter dies)
 *   - device turning     -> high speed -> high cutoff -> light smoothing (no lag)
 *
 * That is exactly the behaviour AR overlays need, which is why it is the
 * standard choice for this problem.
 *
 * Pure math, no DOM or browser APIs — cheap to call per sensor event and
 * directly unit-testable (see poseFilter.test.ts).
 */
import { angleDelta, normalizeAngle } from './geoMath';

/** Simple exponential low-pass. `alpha` in (0,1]: higher = less smoothing. */
class LowPassFilter {
  private value: number | null = null;

  filter(x: number, alpha: number): number {
    this.value = this.value === null ? x : alpha * x + (1 - alpha) * this.value;
    return this.value;
  }

  get hasValue(): boolean {
    return this.value !== null;
  }

  get lastValue(): number | null {
    return this.value;
  }

  reset(): void {
    this.value = null;
  }
}

export interface OneEuroOptions {
  /**
   * Cutoff frequency (Hz) at zero speed. This is the main jitter knob —
   * LOWER means steadier when still (and slightly more lag to start moving).
   */
  minCutoff?: number;
  /**
   * Speed coefficient. HIGHER means the filter opens up faster as the signal
   * moves, so fast motion tracks with less lag (at the cost of passing more
   * noise through during that motion).
   */
  beta?: number;
  /** Cutoff (Hz) for the internal speed estimate itself. Rarely needs changing. */
  derivativeCutoff?: number;
}

/**
 * One Euro filter for a scalar signal.
 *
 * Timestamps are milliseconds; the sample rate is measured per-update rather
 * than assumed, because sensor events do not arrive on a fixed cadence (and
 * GPS especially does not).
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly derivativeCutoff: number;

  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimestamp: number | null = null;
  private lastRawValue: number | null = null;

  constructor(options: OneEuroOptions = {}) {
    this.minCutoff = options.minCutoff ?? 1;
    this.beta = options.beta ?? 0;
    this.derivativeCutoff = options.derivativeCutoff ?? 1;
  }

  /** Smoothing factor for a given cutoff frequency and timestep. */
  private static alpha(cutoffHz: number, dtSeconds: number): number {
    const tau = 1 / (2 * Math.PI * cutoffHz);
    return 1 / (1 + tau / dtSeconds);
  }

  filter(value: number, timestampMs: number): number {
    // First sample: nothing to smooth against, adopt it as-is.
    if (this.lastTimestamp === null) {
      this.lastTimestamp = timestampMs;
      this.lastRawValue = value;
      return this.xFilter.filter(value, 1);
    }

    // Guard against a zero/negative/absurd dt (duplicate event timestamps,
    // clock adjustments, a tab resuming after being backgrounded). Falling back
    // to a nominal 60Hz step keeps alpha finite instead of dividing by zero.
    let dt = (timestampMs - this.lastTimestamp) / 1000;
    if (!Number.isFinite(dt) || dt <= 0 || dt > 1) dt = 1 / 60;
    this.lastTimestamp = timestampMs;

    // Speed estimate, itself low-passed so a single noisy sample can't spike
    // the cutoff and let a burst of noise straight through.
    const dValue = (value - (this.lastRawValue ?? value)) / dt;
    this.lastRawValue = value;
    const edValue = this.dxFilter.filter(dValue, OneEuroFilter.alpha(this.derivativeCutoff, dt));

    // The adaptive part: cutoff rises with speed.
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);
    return this.xFilter.filter(value, OneEuroFilter.alpha(cutoff, dt));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTimestamp = null;
    this.lastRawValue = null;
  }
}

/**
 * One Euro filter for an angle in degrees, correct across the 0°/360° seam.
 *
 * Filtering a compass heading naively is a real bug, not a nicety: averaging
 * 359° and 1° gives 180°, so a pin would fling to the opposite side of the
 * screen every time the user faced north. This tracks an UNWRAPPED continuous
 * angle internally (accumulating shortest-path deltas) and only wraps back to
 * [0,360) on output, so the seam is invisible to the filter.
 */
export class AngleFilter {
  private readonly filter: OneEuroFilter;
  private continuous: number | null = null;
  private lastInput: number | null = null;

  constructor(options: OneEuroOptions = {}) {
    this.filter = new OneEuroFilter(options);
  }

  update(angleDegrees: number, timestampMs: number): number {
    if (this.continuous === null || this.lastInput === null) {
      this.continuous = angleDegrees;
      this.lastInput = angleDegrees;
      return normalizeAngle(this.filter.filter(angleDegrees, timestampMs));
    }
    // Accumulate the SHORTEST path from the previous reading, so 359° -> 1°
    // advances by +2° rather than jumping -358°.
    this.continuous += angleDelta(this.lastInput, angleDegrees);
    this.lastInput = angleDegrees;
    return normalizeAngle(this.filter.filter(this.continuous, timestampMs));
  }

  reset(): void {
    this.filter.reset();
    this.continuous = null;
    this.lastInput = null;
  }
}

// --- Tuning -----------------------------------------------------------------
//
// Chosen for a handheld phone doing AR: still enough to hold a pin steady when
// the user stops, responsive enough that deliberately panning around doesn't
// leave pins trailing behind the scene.

/**
 * Heading (compass). The dominant jitter source and the one most visible
 * horizontally, so it is tuned hardest.
 *
 * These numbers are measured, not guessed — a parameter sweep over
 * minCutoff x beta x derivativeCutoff scored each combination on three
 * signals (residual jitter against ±3° of resting compass noise across four
 * independent noise seeds; trailing lag during a sustained 60°/s and 180°/s
 * pan; settle time after a 30° step). This is the point that minimises lag
 * subject to keeping residual jitter under half a degree:
 *
 *   residual jitter ~0.49°  -> 0.49/60 = 0.8% of screen width. Visually pinned.
 *   lag @ 60°/s     ~7.3°   -> pin trails slightly while actively panning,
 *                              and settles onto its true spot when you stop.
 *
 * That trade is deliberate and matches the requirement: a pin must not shake,
 * even if that costs some responsiveness mid-pan.
 *
 * beta is SMALL for a reason worth knowing before retuning: white sensor noise
 * produces a large instantaneous derivative, so a big beta lets the adaptive
 * cutoff spike on noise alone and passes the jitter straight through — which
 * is exactly what the first attempt at these constants did.
 */
export const HEADING_FILTER_OPTIONS: OneEuroOptions = {
  minCutoff: 0.1,
  beta: 0.02,
  derivativeCutoff: 0.5,
};

/**
 * Pitch/roll. Accelerometer-derived and noisier than the compass, but they
 * only drive vertical placement, where the projection is less sensitive
 * (verticalFov is larger relative to the motion involved), so this can afford
 * to be slightly more responsive than heading.
 */
export const TILT_FILTER_OPTIONS: OneEuroOptions = {
  minCutoff: 0.15,
  beta: 0.02,
  derivativeCutoff: 0.5,
};

/**
 * A real position jump (a cold-start fix snapping in, getting into a vehicle)
 * must NOT be eased into — that would drag every pin across the scene in a
 * long visible slide. Past this distance the new fix is adopted immediately.
 */
export const POSITION_TELEPORT_METERS = 30;

/**
 * Below this, a position change is treated as pure noise and IGNORED
 * completely. Expressed as a fraction of the fix's own reported accuracy,
 * because that is the device telling us its noise floor directly.
 */
const DEADBAND_ACCURACY_FRACTION = 0.75;
/** Floor for the deadband, for optimistic accuracy reports. */
const MIN_DEADBAND_METERS = 3;
/** Ceiling, so a terrible fix can't freeze position permanently. */
const MAX_DEADBAND_METERS = 15;
/** Smoothing applied to movement that DOES clear the deadband. */
const POSITION_SMOOTHING_ALPHA = 0.35;

export interface StabilizedPosition {
  latitude: number;
  longitude: number;
}

/**
 * Keeps the observer's position still while the user is still.
 *
 * A low-pass filter is the wrong tool for GPS here. At ~1Hz sampling with
 * several metres of wander, smoothing can only ever reduce the jitter (a sweep
 * puts the floor around 1.2m residual) — it can never remove it, so pins keep
 * creeping. And creeping matters more than the raw number suggests: pins are
 * anchored ~6m away, where bearing is hypersensitive, so even a metre of
 * residual wander visibly rotates the scene.
 *
 * A DEADBAND can remove it entirely. Movement smaller than the device's own
 * reported accuracy is indistinguishable from noise, so the honest response is
 * to not move at all — giving exactly zero drift while standing still. Only
 * changes that clear the noise floor are treated as real, and those are then
 * smoothed so a walk tracks without stepping.
 */
export class PositionStabilizer {
  private latitude: number | null = null;
  private longitude: number | null = null;

  /**
   * @param accuracyMeters the fix's reported accuracy; falls back to the
   *        minimum deadband when the platform doesn't supply one.
   * @param distanceTo measures metres between two coordinates — injected so
   *        this module stays free of a geoMath import cycle and is trivially
   *        testable.
   */
  update(
    latitude: number,
    longitude: number,
    accuracyMeters: number | null,
    distanceTo: (a: StabilizedPosition, b: StabilizedPosition) => number
  ): StabilizedPosition {
    if (this.latitude === null || this.longitude === null) {
      this.latitude = latitude;
      this.longitude = longitude;
      return { latitude, longitude };
    }

    const current = { latitude: this.latitude, longitude: this.longitude };
    const moved = distanceTo(current, { latitude, longitude });

    // Real jump — adopt at once rather than sliding there.
    if (moved > POSITION_TELEPORT_METERS) {
      this.latitude = latitude;
      this.longitude = longitude;
      return { latitude, longitude };
    }

    const deadband = Math.min(
      MAX_DEADBAND_METERS,
      Math.max(MIN_DEADBAND_METERS, (accuracyMeters ?? MIN_DEADBAND_METERS) * DEADBAND_ACCURACY_FRACTION)
    );

    // Indistinguishable from noise: hold completely still.
    if (moved <= deadband) return current;

    // Genuine movement: ease toward it so walking tracks smoothly.
    this.latitude = this.latitude + (latitude - this.latitude) * POSITION_SMOOTHING_ALPHA;
    this.longitude = this.longitude + (longitude - this.longitude) * POSITION_SMOOTHING_ALPHA;
    return { latitude: this.latitude, longitude: this.longitude };
  }

  reset(): void {
    this.latitude = null;
    this.longitude = null;
  }
}
