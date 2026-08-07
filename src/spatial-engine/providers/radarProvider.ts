import type { PoseListener, SpatialCapabilities, SpatialProvider, SpatialStartOptions } from '../types';
import { GpsSensorProvider } from './gpsSensorProvider';

/**
 * Last-resort mode: position only, no orientation, no AR overlay.
 *
 * Used when the device has no WebXR, no magnetometer and no usable motion
 * sensors — a desktop, typically. Pins can still be listed, created and
 * navigated to by distance; there is simply nothing to align a camera overlay
 * against, so none is attempted. `heading` stays null, which is the signal the
 * UI uses to render the radar/list instead of the camera view.
 */
export class RadarProvider implements SpatialProvider {
  readonly mode = 'RADAR' as const;

  private readonly geo = new GpsSensorProvider('none');

  getCapabilities(): SpatialCapabilities {
    return {
      mode: this.mode,
      hasCamera: !!navigator.mediaDevices?.getUserMedia,
      hasGeolocation: !!navigator.geolocation,
      hasOrientation: false,
    };
  }

  start(_options?: SpatialStartOptions): Promise<void> {
    return this.geo.start();
  }

  stop(): void {
    this.geo.stop();
  }

  onPose(listener: PoseListener): () => void {
    return this.geo.onPose(listener);
  }
}
