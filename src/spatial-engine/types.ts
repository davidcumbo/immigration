// HIMMIH Spatial Engine — shared types. This module is deliberately isolated:
// nothing outside src/spatial-engine and src/components/spatial/src/pages
// depends on it, and it depends on nothing else in the app.

/**
 * How the engine is currently tracking the device, best first. The engine
 * degrades along this list on its own — a device is never refused, it just
 * gets the best mode it can actually support.
 *
 *  WEBXR   — real immersive-ar session (browser does the tracking)
 *  COMPASS — GPS + magnetometer: pins stay aligned to true north
 *  VISUAL  — GPS + inertial sensors, no magnetometer: pins hold their place
 *            for the length of the session, but not against true north
 *  RADAR   — position only: no AR overlay, distance/bearing list instead
 *  ARCORE / ARKIT — reserved for future native shells
 */
export type TrackingMode = 'WEBXR' | 'COMPASS' | 'VISUAL' | 'RADAR' | 'ARCORE' | 'ARKIT' | 'UNKNOWN';

/** The order the TrackingManager falls back through. */
export const TRACKING_FALLBACK_ORDER: TrackingMode[] = ['WEBXR', 'COMPASS', 'VISUAL', 'RADAR'];

/**
 * `geo_pins.tracking_mode` only accepts GPS/WEBXR/ARCORE/ARKIT, and the
 * database is deliberately left untouched by this work — so the newer
 * engine-side modes are stored under the GPS umbrella they all build on.
 */
export type DbTrackingMode = 'GPS' | 'WEBXR' | 'ARCORE' | 'ARKIT';

export function toDbTrackingMode(mode: TrackingMode | null): DbTrackingMode {
  switch (mode) {
    case 'WEBXR': return 'WEBXR';
    case 'ARCORE': return 'ARCORE';
    case 'ARKIT': return 'ARKIT';
    default: return 'GPS';
  }
}

/** What the device actually exposes. Probed once per session by capabilities.ts. */
export interface DeviceCapabilities {
  hasCamera: boolean;
  hasGeolocation: boolean;
  hasWebXR: boolean;
  hasDeviceOrientation: boolean;
  /** An orientation reading referenced to true north was actually observed. */
  hasMagnetometer: boolean;
  hasGyroscope: boolean;
  hasAccelerometer: boolean;
}

export interface GeoCoordinate {
  latitude: number;
  longitude: number;
  altitude?: number | null;
}

export interface Pose extends GeoCoordinate {
  accuracy: number | null;
  /** Compass heading in degrees, 0-360, 0 = true north, clockwise. */
  heading: number | null;
  /** Device tilt front/back in degrees (DeviceOrientationEvent.beta). */
  pitch: number | null;
  /** Device tilt left/right in degrees (DeviceOrientationEvent.gamma). */
  roll: number | null;
}

export interface SpatialCapabilities {
  mode: TrackingMode;
  hasCamera: boolean;
  hasGeolocation: boolean;
  hasOrientation: boolean;
}

export type PoseListener = (pose: Pose) => void;

export interface SpatialStartOptions {
  /**
   * DOM element the WebXR renderer overlays pin cards on top of (the
   * 'dom-overlay' feature) — ignored by every other provider. Must exist
   * before start() is called, so callers create it before starting the
   * session rather than after.
   */
  overlayRoot?: HTMLElement;
}

export interface SpatialProvider {
  readonly mode: TrackingMode;
  start(options?: SpatialStartOptions): Promise<void>;
  stop(): void;
  onPose(listener: PoseListener): () => void;
  getCapabilities(): SpatialCapabilities;
}

export class NotImplementedError extends Error {
  constructor(mode: TrackingMode) {
    super(`${mode} provider is not implemented yet — reserved for a future native integration.`);
    this.name = 'NotImplementedError';
  }
}

export const EMPTY_POSE: Pose = {
  latitude: 0,
  longitude: 0,
  altitude: null,
  accuracy: null,
  heading: null,
  pitch: null,
  roll: null,
};
