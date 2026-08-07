import type { PoseListener, SpatialCapabilities, SpatialProvider, SpatialStartOptions } from '../types';
import { GpsSensorProvider } from './gpsSensorProvider';

/**
 * Real `immersive-ar` WebXR session for camera pass-through + rendering.
 * WebXR itself carries no absolute lat/lng — position/orientation for pin
 * placement still comes from the same GPS+compass pose stream as the plain
 * GPS renderer (via an internal GpsSensorProvider); this class only adds the
 * XRSession camera surface on top. No @types/webxr dependency is added for
 * this — `navigator.xr`/XRSession are accessed as `any`.
 */
export class WebXRProvider implements SpatialProvider {
  readonly mode = 'WEBXR' as const;

  private geoProvider = new GpsSensorProvider();
  private session: any = null;

  static async isSupported(): Promise<boolean> {
    const xr = (navigator as any).xr;
    if (!xr?.isSessionSupported) return false;
    try {
      return await xr.isSessionSupported('immersive-ar');
    } catch {
      return false;
    }
  }

  getCapabilities(): SpatialCapabilities {
    return {
      mode: this.mode,
      hasCamera: true,
      hasGeolocation: !!navigator.geolocation,
      hasOrientation: true,
    };
  }

  async start(options?: SpatialStartOptions): Promise<void> {
    await this.geoProvider.start();
    const xr = (navigator as any).xr;
    const sessionInit: any = {
      requiredFeatures: ['local'],
      optionalFeatures: ['dom-overlay'],
    };
    // Pin cards render as plain DOM (same overlay component as the GPS
    // renderer) composited over the browser's native AR camera passthrough —
    // no separate WebGL scene needed for v1's simple billboarded pin cards.
    if (options?.overlayRoot) {
      sessionInit.domOverlay = { root: options.overlayRoot };
    }
    this.session = await xr.requestSession('immersive-ar', sessionInit);
  }

  stop(): void {
    this.geoProvider.stop();
    this.session?.end?.().catch(() => {});
    this.session = null;
  }

  onPose(listener: PoseListener): () => void {
    return this.geoProvider.onPose(listener);
  }

  getSession(): any {
    return this.session;
  }
}
