import type { Pose, PoseListener, SpatialCapabilities, SpatialProvider, SpatialStartOptions } from '../types';
import { GpsSensorProvider } from './gpsSensorProvider';
import { normalizeAngle, angleDelta } from '../geoMath';

// How hard readings are smoothed. Lower = steadier overlay, more lag.
const SMOOTHING = 0.25;
// Ignore sub-degree gyro noise so a phone resting on a table doesn't drift.
const GYRO_DEADZONE_DPS = 0.6;

/**
 * Visual / inertial tracking — the mode for devices with a camera and motion
 * sensors but NO magnetometer.
 *
 * What it does: derives a *relative* orientation from the device's own sensor
 * fusion (or, failing that, by integrating the gyroscope), so overlays hold
 * their place while the user pans around. Because there is no compass, the
 * zero of that rotation is wherever the phone happened to point when the
 * session started — pins are therefore stable **within a session** but are not
 * aligned to true north, and no attempt is made at a persistent world anchor.
 *
 * Position still comes from GPS, via a composed GpsSensorProvider started with
 * orientation disabled so the two never fight over the same pose fields.
 *
 * Note on the name: real camera-feature (SLAM-style) tracking is not something
 * the web platform exposes — WebXR is the browser's answer to that, and it is
 * already the mode above this one. This module is the honest best-effort for
 * everything that falls through: inertial, not optical.
 */
export class VisualTrackingProvider implements SpatialProvider {
  readonly mode = 'VISUAL' as const;

  private readonly geo = new GpsSensorProvider('none');
  private listeners = new Set<PoseListener>();
  private unsubscribeGeo: (() => void) | null = null;

  private attached = false;
  private usingOrientationEvent = false;
  private lastMotionAt = 0;

  /** Session-relative yaw/pitch/roll, in degrees. */
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  /** First raw orientation reading, used as the session's zero reference. */
  private yawReference: number | null = null;

  getCapabilities(): SpatialCapabilities {
    return {
      mode: this.mode,
      hasCamera: !!navigator.mediaDevices?.getUserMedia,
      hasGeolocation: !!navigator.geolocation,
      hasOrientation: true,
    };
  }

  async start(_options?: SpatialStartOptions): Promise<void> {
    await this.geo.start();
    this.unsubscribeGeo = this.geo.onPose(() => this.emit());

    // Prefer the fused relative orientation the OS already computes — it is
    // far steadier than integrating raw gyro rates ourselves. The motion
    // listener stays as the fallback for devices that expose only rotationRate.
    window.addEventListener('deviceorientation', this.handleOrientation, true);
    window.addEventListener('devicemotion', this.handleMotion, true);
    this.attached = true;
    this.emit();
  }

  stop(): void {
    if (this.attached) {
      window.removeEventListener('deviceorientation', this.handleOrientation, true);
      window.removeEventListener('devicemotion', this.handleMotion, true);
      this.attached = false;
    }
    this.unsubscribeGeo?.();
    this.unsubscribeGeo = null;
    this.geo.stop();
    this.yawReference = null;
    this.lastMotionAt = 0;
  }

  onPose(listener: PoseListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private handleOrientation = (event: DeviceOrientationEvent): void => {
    if (event.alpha == null) return;
    this.usingOrientationEvent = true;

    // Re-zero on the first reading so the session starts looking "forward".
    if (this.yawReference === null) this.yawReference = (360 - event.alpha) % 360;

    const rawYaw = normalizeAngle((360 - event.alpha) % 360 - this.yawReference);
    this.yaw = this.smoothAngle(this.yaw, rawYaw);
    this.pitch = this.smoothLinear(this.pitch, event.beta ?? this.pitch);
    this.roll = this.smoothLinear(this.roll, event.gamma ?? this.roll);
    this.publish();
  };

  private handleMotion = (event: DeviceMotionEvent): void => {
    // Only used where deviceorientation gives nothing; integrating the gyro is
    // strictly worse (it accumulates drift) so it is the last resort.
    if (this.usingOrientationEvent) return;
    const rate = event.rotationRate;
    if (!rate || rate.alpha == null) return;

    const now = performance.now();
    if (this.lastMotionAt === 0) { this.lastMotionAt = now; return; }
    const dt = Math.min((now - this.lastMotionAt) / 1000, 0.25);
    this.lastMotionAt = now;

    if (Math.abs(rate.alpha) > GYRO_DEADZONE_DPS) {
      this.yaw = normalizeAngle(this.yaw - rate.alpha * dt);
    }
    if (rate.beta != null && Math.abs(rate.beta) > GYRO_DEADZONE_DPS) {
      this.pitch = this.pitch + rate.beta * dt;
    }
    this.publish();
  };

  /** Exponential smoothing that crosses the 0/360 boundary correctly. */
  private smoothAngle(current: number, target: number): number {
    return normalizeAngle(current + angleDelta(current, target) * SMOOTHING);
  }

  private smoothLinear(current: number, target: number): number {
    return current + (target - current) * SMOOTHING;
  }

  private publish(): void {
    this.geo.setOrientation(this.yaw, this.pitch, this.roll);
  }

  private emit(): void {
    const pose: Pose = this.geo.getPose();
    this.listeners.forEach((listener) => listener(pose));
  }
}
