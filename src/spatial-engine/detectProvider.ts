import type { SpatialProvider, TrackingMode } from './types';
import { GpsSensorProvider } from './providers/gpsSensorProvider';
import { WebXRProvider } from './providers/webxrProvider';
import { VisualTrackingProvider } from './providers/visualTrackingProvider';
import { RadarProvider } from './providers/radarProvider';
import { ArCoreProvider } from './providers/arcoreProvider.stub';
import { ArKitProvider } from './providers/arkitProvider.stub';

declare global {
  interface Window {
    // Hook point for a future native app shell (Android/iOS wrapper) to
    // announce native AR support. TrackingManager reads it before the web
    // fallback chain, so a native build slots in without touching callers.
    __HIMMIH_NATIVE__?: { arSupport?: 'ARCORE' | 'ARKIT' };
  }
}

/**
 * Maps a tracking mode to its provider. Mode *selection* (capability probing
 * and fallback) belongs to TrackingManager — this is only the factory.
 */
export function createProvider(mode: TrackingMode): SpatialProvider {
  switch (mode) {
    case 'WEBXR': return new WebXRProvider();
    case 'COMPASS': return new GpsSensorProvider('absolute');
    case 'VISUAL': return new VisualTrackingProvider();
    case 'ARCORE': return new ArCoreProvider();
    case 'ARKIT': return new ArKitProvider();
    case 'RADAR':
    default: return new RadarProvider();
  }
}
