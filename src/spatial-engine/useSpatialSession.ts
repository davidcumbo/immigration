import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceCapabilities, Pose, SpatialStartOptions, TrackingMode } from './types';
import { TrackingManager, type TrackingState } from './TrackingManager';
import { requestOrientationPermission } from './permissions';

export type SpatialStatus = 'idle' | 'detecting' | 'starting' | 'active' | 'error';

// How often the throttled `pose` React state refreshes. Sensor events arrive
// far faster than this; poseRef carries those at full rate for render loops.
const POSE_STATE_INTERVAL_MS = 200;

export interface UseSpatialSessionResult {
  status: SpatialStatus;
  /**
   * Throttled for display use. Render loops must read `poseRef` instead —
   * this only refreshes a few times a second on purpose.
   */
  pose: Pose | null;
  /**
   * Always the newest pose, updated without re-rendering. This is what an
   * animation-frame loop should read: orientation events fire up to ~60x a
   * second, and turning each one into React state would re-render the whole
   * overlay every frame.
   */
  poseRef: React.MutableRefObject<Pose | null>;
  /** The tracking mode actually in use, chosen by the TrackingManager. */
  mode: TrackingMode | null;
  error: string | null;
  capabilities: DeviceCapabilities | null;
  /** Modes that were tried and refused before settling on `mode`. */
  degradedFrom: TrackingMode[];
  /**
   * Must be called synchronously from the user-gesture handler that opens the
   * camera (e.g. a button's onClick), with no prior `await` in that handler —
   * iOS Safari only grants the motion-permission prompt this triggers when it
   * is the first thing to run in that gesture's call stack.
   */
  start: (options?: SpatialStartOptions) => Promise<void>;
  stop: () => void;
}

/**
 * React binding for the TrackingManager. Holds no tracking logic of its own —
 * it starts/stops the manager and mirrors its state into React.
 */
export function useSpatialSession(): UseSpatialSessionResult {
  const managerRef = useRef<TrackingManager | null>(null);
  if (managerRef.current === null) managerRef.current = new TrackingManager();
  const manager = managerRef.current;

  const [trackingState, setTrackingState] = useState<TrackingState>(() => manager.getState());
  const [pose, setPose] = useState<Pose | null>(null);
  const poseRef = useRef<Pose | null>(null);
  const lastPoseStateAtRef = useRef(0);

  useEffect(() => {
    const offState = manager.onStateChange(setTrackingState);
    // poseRef is always current; the React state behind it is throttled so that
    // sensor events don't drive a re-render each.
    const offPose = manager.onPose((next) => {
      poseRef.current = next;
      const now = Date.now();
      if (now - lastPoseStateAtRef.current >= POSE_STATE_INTERVAL_MS) {
        lastPoseStateAtRef.current = now;
        setPose(next);
      }
    });
    return () => { offState(); offPose(); };
  }, [manager]);

  const start = useCallback(async (options?: SpatialStartOptions) => {
    try {
      // Must stay first: on iOS the motion prompt is only granted inside the
      // originating user gesture.
      await requestOrientationPermission();
    } catch {
      // A refused motion prompt is not fatal any more — the manager will just
      // land on a mode that doesn't need those sensors (Radar).
    }
    try {
      await manager.start(options);
      if (poseRef.current) setPose(poseRef.current);
    } catch {
      // State already carries the error; nothing to rethrow into render.
    }
  }, [manager]);

  const stop = useCallback(() => {
    manager.stop();
    poseRef.current = null;
    lastPoseStateAtRef.current = 0;
    setPose(null);
  }, [manager]);

  useEffect(() => () => { manager.stop(); }, [manager]);

  return {
    status: trackingState.status,
    pose,
    poseRef,
    mode: trackingState.mode === 'UNKNOWN' ? null : trackingState.mode,
    error: trackingState.error,
    capabilities: trackingState.capabilities,
    degradedFrom: trackingState.degradedFrom,
    start,
    stop,
  };
}
