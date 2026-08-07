import type { DeviceCapabilities } from './types';

// Sensor probing is deliberately short-lived: listeners are attached, the first
// useful readings are collected, and everything is torn down again. Nothing here
// leaves a running loop behind (see PERFORMANCE in the engine's brief).

const PROBE_MS = 1200;

/** True if the browser can open an immersive-ar session. */
async function probeWebXR(): Promise<boolean> {
  const xr = (navigator as any).xr;
  if (!xr?.isSessionSupported) return false;
  try {
    return await xr.isSessionSupported('immersive-ar');
  } catch {
    return false;
  }
}

/**
 * Listens briefly for orientation events to learn what the device really has.
 * `absolute` (or Safari's webkitCompassHeading) is the only trustworthy signal
 * that a magnetometer is present — the plain event fires on gyro-only devices
 * too, with a relative, drifting alpha.
 */
function probeOrientation(): Promise<{ hasDeviceOrientation: boolean; hasMagnetometer: boolean }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      resolve({ hasDeviceOrientation: false, hasMagnetometer: false });
      return;
    }

    let sawEvent = false;
    let sawAbsolute = false;

    const onEvent = (event: Event) => {
      const e = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
      if (e.alpha == null && typeof e.webkitCompassHeading !== 'number') return;
      sawEvent = true;
      if (typeof e.webkitCompassHeading === 'number' || e.absolute === true) {
        sawAbsolute = true;
        finish();
      }
    };

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('deviceorientationabsolute', onEvent, true);
      window.removeEventListener('deviceorientation', onEvent, true);
      resolve({ hasDeviceOrientation: sawEvent, hasMagnetometer: sawAbsolute });
    };

    window.addEventListener('deviceorientationabsolute', onEvent, true);
    window.addEventListener('deviceorientation', onEvent, true);
    const timer = window.setTimeout(finish, PROBE_MS);
  });
}

/** Looks for real gyroscope / accelerometer samples on the motion event. */
function probeMotion(): Promise<{ hasGyroscope: boolean; hasAccelerometer: boolean }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      resolve({ hasGyroscope: false, hasAccelerometer: false });
      return;
    }

    let hasGyroscope = false;
    let hasAccelerometer = false;
    let done = false;

    const onMotion = (event: DeviceMotionEvent) => {
      const rate = event.rotationRate;
      const accel = event.acceleration ?? event.accelerationIncludingGravity;
      if (rate && (rate.alpha != null || rate.beta != null || rate.gamma != null)) hasGyroscope = true;
      if (accel && (accel.x != null || accel.y != null || accel.z != null)) hasAccelerometer = true;
      if (hasGyroscope && hasAccelerometer) finish();
    };

    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('devicemotion', onMotion, true);
      resolve({ hasGyroscope, hasAccelerometer });
    };

    window.addEventListener('devicemotion', onMotion, true);
    const timer = window.setTimeout(finish, PROBE_MS);
  });
}

let cached: DeviceCapabilities | null = null;

/**
 * Probes the device once and caches the answer for the tab's lifetime —
 * hardware does not change mid-session, and re-probing would re-attach sensor
 * listeners on every camera open.
 *
 * Call only AFTER any iOS motion-permission prompt has been granted, or the
 * orientation/motion probes will legitimately come back empty.
 */
export async function detectCapabilities(force = false): Promise<DeviceCapabilities> {
  if (cached && !force) return cached;

  const [webxr, orientation, motion] = await Promise.all([
    probeWebXR(),
    probeOrientation(),
    probeMotion(),
  ]);

  cached = {
    hasCamera: typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
    hasGeolocation: typeof navigator !== 'undefined' && !!navigator.geolocation,
    hasWebXR: webxr,
    hasDeviceOrientation: orientation.hasDeviceOrientation,
    hasMagnetometer: orientation.hasMagnetometer,
    hasGyroscope: motion.hasGyroscope,
    hasAccelerometer: motion.hasAccelerometer,
  };
  return cached;
}

/** Test/debug hook — drops the cached probe result. */
export function resetCapabilitiesCache(): void {
  cached = null;
}
