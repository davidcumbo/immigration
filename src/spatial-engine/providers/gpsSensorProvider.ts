import type { Pose, PoseListener, SpatialCapabilities, SpatialProvider, SpatialStartOptions } from '../types';
import { EMPTY_POSE } from '../types';
import { distanceMeters } from '../geoMath';
import {
  AngleFilter,
  PositionStabilizer,
  HEADING_FILTER_OPTIONS,
  TILT_FILTER_OPTIONS,
} from '../poseFilter';
import { requestCurrentPosition } from '../../lib/permissionAsk';

// Initial fix: a recent cached position is accepted so the UI comes up fast.
// This is safe here (unlike ComplianceGate's GpsDemand, where a replayed fix
// would defeat the point) because the live watch below immediately refines it,
// and a pin is always written from the newest pose at submit time.
const INITIAL_FIX_OPTS: PositionOptions = { enableHighAccuracy: true, maximumAge: 60000, timeout: 12000 };
// Retry when the high-accuracy fix times out: dropping enableHighAccuracy uses
// wifi/IP positioning, which answers in seconds where GPS can stall for a
// minute indoors or on a desktop with no GPS radio at all.
const COARSE_FIX_OPTS: PositionOptions = { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 };
// Continuous tracking stays high-accuracy and uncached — this is what actually
// drives pin placement once the session is live.
const WATCH_OPTS: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 27000 };

function getPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    requestCurrentPosition(resolve, reject, options);
  });
}

/**
 * How this provider sources heading/pitch/roll:
 *  - 'absolute': only north-referenced readings (true COMPASS tracking)
 *  - 'none':     position only — used by the Visual and Radar providers, which
 *                either supply their own orientation or need none at all
 */
export type OrientationSource = 'absolute' | 'none';

/**
 * GPS + magnetometer tracking. Callers are expected to have already resolved
 * the iOS motion-permission prompt via requestOrientationPermission() before
 * calling start() — this class does not request it itself, so it can be reused
 * unprompted inside the WebXR, Visual and Radar providers.
 */
export class GpsSensorProvider implements SpatialProvider {
  readonly mode = 'COMPASS' as const;

  private watchId: number | null = null;
  private orientationAttached = false;
  private hasAbsoluteHeading = false;
  private listeners = new Set<PoseListener>();
  private pose: Pose = { ...EMPTY_POSE };

  // Sensor smoothing. Without these, raw magnetometer/GPS noise is projected
  // straight to screen position and pins visibly shake in place — see the
  // header comment in ../poseFilter.ts for why the amplification is so large.
  private readonly headingFilter = new AngleFilter(HEADING_FILTER_OPTIONS);
  private readonly pitchFilter = new AngleFilter(TILT_FILTER_OPTIONS);
  private readonly rollFilter = new AngleFilter(TILT_FILTER_OPTIONS);
  private readonly positionStabilizer = new PositionStabilizer();

  constructor(private readonly orientationSource: OrientationSource = 'absolute') {}

  getCapabilities(): SpatialCapabilities {
    return {
      mode: this.mode,
      hasCamera: !!navigator.mediaDevices?.getUserMedia,
      hasGeolocation: !!navigator.geolocation,
      hasOrientation: typeof DeviceOrientationEvent !== 'undefined',
    };
  }

  /** Latest known pose — lets a composing provider seed its own state. */
  getPose(): Pose {
    return this.pose;
  }

  /** Lets a composing provider publish an orientation it computed itself. */
  setOrientation(heading: number | null, pitch: number | null, roll: number | null): void {
    this.pose = { ...this.pose, heading, pitch, roll };
    this.emit();
  }

  async start(_options?: SpatialStartOptions): Promise<void> {
    if (!navigator.geolocation) throw new Error('geolocation_unsupported');

    // getCurrentPosition, not watchPosition, for the initial fix: several
    // browsers (notably desktop Chrome) don't reliably fire watchPosition's
    // error callback on timeout, so awaiting a watchPosition promise directly
    // could hang forever with no error and no position. getCurrentPosition's
    // `timeout` is honored consistently, so this always settles.
    let initial: GeolocationPosition;
    try {
      initial = await getPosition(INITIAL_FIX_OPTS);
    } catch (err: any) {
      // PERMISSION_DENIED is final — retrying can't help and would just stall
      // the user behind a second identical failure.
      if (err?.code === 1 /* PERMISSION_DENIED */) throw new Error('geolocation_permission_denied');
      initial = await getPosition(COARSE_FIX_OPTS).catch(() => {
        throw new Error(err?.code === 3 ? 'geolocation_timeout' : 'geolocation_unavailable');
      });
    }
    this.applyPosition(initial);

    // Now switch to watchPosition for live updates — its timeout unreliability
    // doesn't matter here since we already have a fix and just keep the last
    // known pose if a later update errors.
    this.watchId = navigator.geolocation.watchPosition(
      (position) => this.applyPosition(position),
      () => { /* keep last known pose */ },
      WATCH_OPTS
    );

    // 'none' means a composing provider owns orientation (Visual) or there is
    // no overlay to orient (Radar) — no listeners, no wasted sensor wake-ups.
    if (this.orientationSource === 'none') return;

    window.addEventListener('deviceorientationabsolute', this.handleOrientation as EventListener, true);
    window.addEventListener('deviceorientation', this.handleOrientation as EventListener, true);
    this.orientationAttached = true;
  }

  private applyPosition(position: GeolocationPosition): void {
    const { latitude, longitude, altitude, accuracy } = position.coords;

    // Deadbanded: while the user is standing still, GPS wander smaller than the
    // fix's own accuracy is ignored outright, so the observer position — and
    // therefore every pin's bearing — stays perfectly fixed. See
    // PositionStabilizer for why smoothing alone isn't enough here.
    const stable = this.positionStabilizer.update(latitude, longitude, accuracy ?? null, distanceMeters);

    this.pose = {
      ...this.pose,
      latitude: stable.latitude,
      longitude: stable.longitude,
      altitude,
      accuracy,
    };
    this.emit();
  }

  stop(): void {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    if (this.orientationAttached) {
      window.removeEventListener('deviceorientationabsolute', this.handleOrientation as EventListener, true);
      window.removeEventListener('deviceorientation', this.handleOrientation as EventListener, true);
      this.orientationAttached = false;
    }
    // Clear smoothing state: a session restarted somewhere else entirely must
    // not ease in from the last session's heading/position.
    this.headingFilter.reset();
    this.pitchFilter.reset();
    this.rollFilter.reset();
    this.positionStabilizer.reset();
    this.hasAbsoluteHeading = false;
  }

  onPose(listener: PoseListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private handleOrientation = (event: DeviceOrientationEvent): void => {
    const webkitHeading = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
    const isAbsolute = typeof webkitHeading === 'number' || event.absolute === true;

    // Both `deviceorientationabsolute` and `deviceorientation` are subscribed,
    // because no single one of them is available everywhere. On Android the
    // plain event carries a RELATIVE alpha (arbitrary zero, and it drifts), so
    // letting it through after an absolute reading would silently replace a
    // north-referenced heading with a meaningless one — and world-anchored
    // pins would slide off their real position.
    if (this.hasAbsoluteHeading && !isAbsolute) return;
    if (isAbsolute) this.hasAbsoluteHeading = true;

    // Safari exposes a true compass heading directly; elsewhere the absolute
    // alpha counts anticlockwise from north, hence 360 - alpha.
    const rawHeading = typeof webkitHeading === 'number'
      ? webkitHeading
      : (event.alpha != null ? (360 - event.alpha) % 360 : this.pose.heading);

    // Smooth before publishing. These events fire ~60x/second carrying raw
    // magnetometer/accelerometer values that wobble by degrees even when the
    // phone is flat on a table, and projectToScreen turns every one of those
    // degrees into ~1.7% of screen width. Filtering here (rather than at the
    // render loop) means every consumer — the rAF overlay, the radar, and the
    // pose written into a newly created pin — sees the same steady value.
    const now = Date.now();
    this.pose = {
      ...this.pose,
      heading: rawHeading == null ? null : this.headingFilter.update(rawHeading, now),
      pitch: event.beta == null ? null : this.pitchFilter.update(event.beta, now),
      roll: event.gamma == null ? null : this.rollFilter.update(event.gamma, now),
    };
    this.emit();
  };

  private emit(): void {
    this.listeners.forEach((listener) => listener(this.pose));
  }
}
