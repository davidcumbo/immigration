import type {
  DeviceCapabilities, Pose, PoseListener, SpatialProvider, SpatialStartOptions, TrackingMode,
} from './types';
import { TRACKING_FALLBACK_ORDER } from './types';
import { detectCapabilities } from './capabilities';
import { createProvider } from './detectProvider';

export type TrackingStatus = 'idle' | 'detecting' | 'starting' | 'active' | 'error';

export interface TrackingState {
  status: TrackingStatus;
  mode: TrackingMode;
  capabilities: DeviceCapabilities | null;
  error: string | null;
  /** Modes that were tried and refused before landing on the current one. */
  degradedFrom: TrackingMode[];
}

export type TrackingStateListener = (state: TrackingState) => void;

const START_TIMEOUT_MS = 25000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

/**
 * Owns everything about *how* the device is tracked: capability detection,
 * mode selection, sensor start/stop, and the fallback chain. UI components ask
 * it to start and then just render whatever state it reports — none of this
 * logic lives in a component.
 *
 * The chain is WEBXR → COMPASS → VISUAL → RADAR. A mode is skipped when the
 * probed capabilities rule it out, and demoted when it is theoretically
 * supported but refuses to start (an advertised AR session that fails, a
 * compass that never delivers a north-referenced reading, and so on). Radar
 * needs nothing but a position, so the chain effectively cannot dead-end while
 * geolocation works — a device is never turned away for lacking a compass.
 *
 * ARCore/ARKit sit above WebXR and are selected only when a native shell
 * announces itself on `window.__HIMMIH_NATIVE__`; their providers are still
 * stubs, so a native build plugs in here without touching callers.
 */
export class TrackingManager {
  private provider: SpatialProvider | null = null;
  private unsubscribeProvider: (() => void) | null = null;
  private poseListeners = new Set<PoseListener>();
  private stateListeners = new Set<TrackingStateListener>();

  private state: TrackingState = {
    status: 'idle',
    mode: 'UNKNOWN',
    capabilities: null,
    error: null,
    degradedFrom: [],
  };

  getState(): TrackingState {
    return this.state;
  }

  onPose(listener: PoseListener): () => void {
    this.poseListeners.add(listener);
    return () => { this.poseListeners.delete(listener); };
  }

  onStateChange(listener: TrackingStateListener): () => void {
    this.stateListeners.add(listener);
    return () => { this.stateListeners.delete(listener); };
  }

  /**
   * Which modes are worth attempting on this hardware, best first.
   * Capability gating here is what stops us from, say, opening a camera
   * overlay on a device that can never orient it.
   */
  private candidateModes(caps: DeviceCapabilities): TrackingMode[] {
    const native = typeof window !== 'undefined' ? window.__HIMMIH_NATIVE__?.arSupport : undefined;
    const ordered: TrackingMode[] = native ? [native, ...TRACKING_FALLBACK_ORDER] : [...TRACKING_FALLBACK_ORDER];

    return ordered.filter((mode) => {
      switch (mode) {
        case 'ARCORE':
        case 'ARKIT': return true; // gated by the native bridge above
        case 'WEBXR': return caps.hasWebXR;
        // A compass overlay is pointless without a north reference.
        case 'COMPASS': return caps.hasGeolocation && caps.hasMagnetometer;
        // Inertial tracking needs a camera to overlay and *some* motion sensing.
        case 'VISUAL': return caps.hasGeolocation && caps.hasCamera
          && (caps.hasDeviceOrientation || caps.hasGyroscope);
        case 'RADAR': return caps.hasGeolocation;
        default: return false;
      }
    });
  }

  /** Runs detection then the fallback chain. Resolves with the mode that won. */
  async start(options?: SpatialStartOptions): Promise<TrackingMode> {
    this.setState({ status: 'detecting', error: null, degradedFrom: [] });

    let capabilities: DeviceCapabilities;
    try {
      capabilities = await detectCapabilities();
    } catch (err: any) {
      this.setState({ status: 'error', error: err?.message || 'capability_detection_failed' });
      throw err;
    }
    this.setState({ capabilities });

    const candidates = this.candidateModes(capabilities);
    if (candidates.length === 0) {
      this.setState({ status: 'error', mode: 'UNKNOWN', error: 'no_tracking_mode_available' });
      throw new Error('no_tracking_mode_available');
    }

    const degradedFrom: TrackingMode[] = [];
    let lastError: unknown = null;

    for (const mode of candidates) {
      this.setState({ status: 'starting', mode });
      try {
        const provider = createProvider(mode);
        this.provider = provider;
        this.unsubscribeProvider = provider.onPose((pose) => this.emitPose(pose));
        await withTimeout(provider.start(options), START_TIMEOUT_MS, 'spatial_start_timeout');
        this.setState({ status: 'active', mode, error: null, degradedFrom });
        return mode;
      } catch (err) {
        lastError = err;
        console.warn(`[spatial] ${mode} unavailable, falling back:`, err);
        degradedFrom.push(mode);
        this.teardownProvider();
      }
    }

    const message = (lastError as Error)?.message || 'no_tracking_mode_available';
    this.setState({ status: 'error', mode: 'UNKNOWN', error: message, degradedFrom });
    throw new Error(message);
  }

  stop(): void {
    this.teardownProvider();
    this.setState({ status: 'idle', mode: 'UNKNOWN', error: null, degradedFrom: [] });
  }

  private teardownProvider(): void {
    this.unsubscribeProvider?.();
    this.unsubscribeProvider = null;
    this.provider?.stop();
    this.provider = null;
  }

  private emitPose(pose: Pose): void {
    this.poseListeners.forEach((listener) => listener(pose));
  }

  private setState(patch: Partial<TrackingState>): void {
    this.state = { ...this.state, ...patch };
    this.stateListeners.forEach((listener) => listener(this.state));
  }
}
