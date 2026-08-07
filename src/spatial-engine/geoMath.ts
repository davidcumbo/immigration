// Pure math for the AR overlay: distance/bearing between geo coordinates, and
// projecting a target coordinate onto the camera view given the observer's
// current pose. No DOM/browser APIs here — kept pure so it's cheap to call
// every requestAnimationFrame tick and easy to unit test (see geoMath.test.ts).
import type { GeoCoordinate, Pose } from './types';

const EARTH_RADIUS_METERS = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Wraps an angle in degrees to [0, 360). */
export function normalizeAngle(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Shortest signed delta (to - from) in degrees, in range (-180, 180]. */
export function angleDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

/** Haversine great-circle distance in meters. */
export function distanceMeters(a: GeoCoordinate, b: GeoCoordinate): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing (0-360, 0 = north, clockwise) from a to b. */
export function bearingDegrees(a: GeoCoordinate, b: GeoCoordinate): number {
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return normalizeAngle(toDeg(Math.atan2(y, x)));
}

export interface ScreenProjection {
  /** 0..1 fraction of screen width, 0.5 = center. */
  x: number;
  /** 0..1 fraction of screen height, 0.5 = center. */
  y: number;
  /** False when the target is out of FOV, out of range, or behind the observer. */
  visible: boolean;
  distanceMeters: number;
  /** Size multiplier for the pin card, 0.4..1 — closer pins render bigger. */
  scale: number;
}

export interface ProjectionOptions {
  /** Camera horizontal field of view in degrees. */
  fovDegrees?: number;
  /** Camera vertical field of view in degrees. Defaults to a portrait-ish fraction of fovDegrees. */
  verticalFovDegrees?: number;
  /** Pins farther than this (meters) are not rendered. */
  maxRenderDistance?: number;
}

const DEFAULT_FOV = 60;
const DEFAULT_MAX_DISTANCE = 50;
const MIN_ANGLE_DISTANCE_METERS = 0.3;

/**
 * Projects a target coordinate into normalized screen space given the
 * observer's current pose (position + compass heading + device pitch).
 * This is a linear angle-to-screen-fraction mapping (not a true perspective
 * projection) — deliberately simple so it stays cheap on every animation
 * frame and works identically for the GPS-overlay and WebXR renderers.
 */
export function projectToScreen(
  observer: Pose,
  target: GeoCoordinate,
  options: ProjectionOptions = {}
): ScreenProjection {
  const fov = options.fovDegrees ?? DEFAULT_FOV;
  const verticalFov = options.verticalFovDegrees ?? fov * 0.75;
  const maxDistance = options.maxRenderDistance ?? DEFAULT_MAX_DISTANCE;

  const distance = distanceMeters(observer, target);
  const heading = observer.heading ?? 0;
  const targetBearing = bearingDegrees(observer, target);
  const horizontalDelta = angleDelta(heading, targetBearing);

  const altitudeDiff = (target.altitude ?? observer.altitude ?? 0) - (observer.altitude ?? 0);
  // Below ~0.3m the bearing/elevation between two coordinates is pure GPS
  // noise, so treat a pin that close as straight ahead rather than letting it
  // jitter around the view.
  const verticalAngleToTarget = distance > MIN_ANGLE_DISTANCE_METERS ? toDeg(Math.atan2(altitudeDiff, distance)) : 0;
  const pitch = observer.pitch ?? 0;
  const verticalDelta = verticalAngleToTarget - pitch;

  const withinHorizontalFov = Math.abs(horizontalDelta) <= fov / 2;
  const withinVerticalFov = Math.abs(verticalDelta) <= verticalFov / 2;
  // No lower distance bound: a pin dropped where you stand is 0m away and must
  // still render. Requiring distance > 0.5 here made every pin created at the
  // user's own position permanently invisible.
  const visible = distance <= maxDistance && withinHorizontalFov && withinVerticalFov;

  return {
    x: 0.5 + horizontalDelta / fov,
    y: 0.5 - verticalDelta / verticalFov,
    visible,
    distanceMeters: distance,
    scale: Math.max(0.4, 1 - distance / maxDistance),
  };
}

/** Travels `distanceMeters` from `origin` along `bearingDeg`, on the sphere. */
export function destinationPoint(origin: GeoCoordinate, bearingDeg: number, distanceMeters: number): GeoCoordinate {
  const angular = distanceMeters / EARTH_RADIUS_METERS;
  const bearing = toRad(bearingDeg);
  const lat1 = toRad(origin.latitude);
  const lon1 = toRad(origin.longitude);

  const sinLat2 = Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing);
  const lat2 = Math.asin(sinLat2);
  const y = Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1);
  const x = Math.cos(angular) - Math.sin(lat1) * sinLat2;
  const lon2 = lon1 + Math.atan2(y, x);

  return {
    latitude: toDeg(lat2),
    longitude: ((toDeg(lon2) + 540) % 360) - 180,
    altitude: origin.altitude ?? null,
  };
}

/**
 * Inverse of projectToScreen: turns a tapped point (0..1 screen fractions)
 * into a world coordinate sitting `distanceMeters` along that view ray.
 *
 * A camera gives direction but no depth, so the distance is an assumption —
 * the pin lands on the ray the user pointed at, at arm's/room's length. That
 * is what makes a tapped pin reappear in the same real-world spot: it is
 * stored as a true lat/lng/altitude, not as a screen position.
 */
export function screenToWorld(
  observer: Pose,
  screenX: number,
  screenY: number,
  distanceMeters: number,
  options: ProjectionOptions = {}
): GeoCoordinate {
  const fov = options.fovDegrees ?? DEFAULT_FOV;
  const verticalFov = options.verticalFovDegrees ?? fov * 0.75;

  const bearing = normalizeAngle((observer.heading ?? 0) + (screenX - 0.5) * fov);
  const elevation = (observer.pitch ?? 0) + (0.5 - screenY) * verticalFov;
  const elevationRad = toRad(elevation);

  // Split the slant range into its ground and vertical components, so the
  // pin projects back to exactly the tapped point.
  const groundDistance = Math.max(distanceMeters * Math.cos(elevationRad), 0);
  const ground = destinationPoint(observer, bearing, groundDistance);

  return {
    latitude: ground.latitude,
    longitude: ground.longitude,
    altitude: (observer.altitude ?? 0) + distanceMeters * Math.sin(elevationRad),
  };
}
