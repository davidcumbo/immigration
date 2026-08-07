import type { PoseListener, SpatialCapabilities, SpatialProvider, SpatialStartOptions } from '../types';
import { NotImplementedError } from '../types';

/**
 * Interface-only placeholder for a future native ARKit integration (iOS app
 * wrapper). Implements SpatialProvider so detectProvider.ts / call sites
 * never need to change when this becomes real.
 */
export class ArKitProvider implements SpatialProvider {
  readonly mode = 'ARKIT' as const;

  getCapabilities(): SpatialCapabilities {
    return { mode: this.mode, hasCamera: false, hasGeolocation: false, hasOrientation: false };
  }

  async start(_options?: SpatialStartOptions): Promise<void> {
    throw new NotImplementedError(this.mode);
  }

  stop(): void {
    // Nothing to tear down — start() always throws before anything is acquired.
  }

  onPose(_listener: PoseListener): () => void {
    return () => {};
  }
}
