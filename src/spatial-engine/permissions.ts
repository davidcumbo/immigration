// iOS 13+ (Safari) requires DeviceOrientationEvent.requestPermission() to be
// called synchronously inside the user gesture that triggers it — no `await`
// before it, or the prompt is silently refused. Callers (useSpatialSession)
// must invoke this as the very first thing inside a click handler.
export async function requestOrientationPermission(): Promise<void> {
  const DOE = (window as any).DeviceOrientationEvent;
  if (!DOE || typeof DOE.requestPermission !== 'function') return; // Android/desktop: no gated prompt
  const result = await DOE.requestPermission();
  if (result !== 'granted') throw new Error('orientation_permission_denied');
}

/** True on the platforms where opening sensors *must* come from a user tap. */
export function needsMotionGesture(): boolean {
  if (typeof window === 'undefined') return false;
  const DOE = (window as any).DeviceOrientationEvent;
  return !!DOE && typeof DOE.requestPermission === 'function';
}

async function permissionState(name: string): Promise<PermissionState | 'unsupported'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unsupported';
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    // Firefox throws for 'camera'; Safari has no Permissions API for it at all.
    return 'unsupported';
  }
}

/**
 * Whether the camera session can start on its own, without making the user tap
 * "Open camera" again.
 *
 * Browsers remember a granted camera/location permission per origin, so once
 * the user has said yes there is nothing left to ask — re-showing a gate every
 * visit is friction we add, not something the platform requires. We only keep
 * the gate when a prompt would genuinely appear:
 *   - a permission is still 'prompt' or 'denied', or we cannot tell, or
 *   - iOS, where the motion prompt must come from a real tap every time.
 */
export async function canAutoStartCamera(): Promise<boolean> {
  if (needsMotionGesture()) return false;

  const [camera, geolocation] = await Promise.all([
    permissionState('camera'),
    permissionState('geolocation'),
  ]);

  return camera === 'granted' && geolocation === 'granted';
}

/**
 * The map-only counterpart. A map needs a position to centre on but no camera
 * and no motion sensors, so gating it behind `canAutoStartCamera` would leave
 * the map stuck on its fallback city for anyone who never granted the camera.
 */
export async function canAutoStartLocation(): Promise<boolean> {
  return (await permissionState('geolocation')) === 'granted';
}
