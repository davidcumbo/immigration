import type { PoseListener, SpatialCapabilities, SpatialProvider, SpatialStartOptions } from '../types';
import { NotImplementedError } from '../types';

/**
 * Interface-only placeholder for a future native ARCore integration (Android
 * app wrapper). Implements SpatialProvider so detectProvider.ts / call sites
 * never need to change when this becomes real.
 */
export class ArCoreProvider implements SpatialProvider {
  readonly mode = 'ARCORE' as const;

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
