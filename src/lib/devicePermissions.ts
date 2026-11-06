import { nativeBridge } from './nativeBridge';

/**
 * What the device allows this app (Settings › Permissões do dispositivo). Read without asking, and
 * asked for only when the member taps Ativar on that screen (the owner, 2026-11-06: allowed there once,
 * a feature never has to ask again in the middle of what the member is doing).
 * The camera, microphone and location come from the Permissions API, which the phone's WebView and
 * the browser both answer when they can; the notifications come from the phone (the push bridge) or
 * from the browser's own Notification permission. 'unknown' is an honest answer — the screen then says
 * the device's settings have the last word.
 */

export type DevicePermissionName = 'camera' | 'microphone' | 'geolocation' | 'notifications';
export type DevicePermissionLevel = 'granted' | 'denied' | 'prompt' | 'unknown';

function level(state: string | undefined): DevicePermissionLevel {
  return state === 'granted' || state === 'denied' || state === 'prompt' ? state : 'unknown';
}

async function permissionStatus(name: Exclude<DevicePermissionName, 'notifications'>): Promise<PermissionStatus | null> {
  try {
    const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
    if (!permissions || typeof permissions.query !== 'function') return null;
    return await permissions.query({ name } as PermissionDescriptor);
  } catch {
    return null;
  }
}

export async function queryDevicePermission(name: DevicePermissionName): Promise<DevicePermissionLevel> {
  if (name === 'notifications') {
    const bridge = nativeBridge();
    if (bridge) return bridge.push.permission();
    if (typeof Notification === 'undefined') return 'unknown';
    return Notification.permission === 'default' ? 'prompt' : level(Notification.permission);
  }
  const status = await permissionStatus(name);
  return status ? level(status.state) : 'unknown';
}

/**
 * Asks the device for one permission the way the feature that needs it would, and answers what it
 * allows now. The camera or microphone stream it opens is closed at once: nothing is recorded. The
 * notifications register this device for the member, as Settings › Notificações does.
 */
export async function requestDevicePermission(name: DevicePermissionName, userId?: string): Promise<DevicePermissionLevel> {
  if (name === 'notifications') {
    const bridge = nativeBridge();
    if (bridge) {
      if (userId) await bridge.push.register(userId).catch(() => undefined);
      return bridge.push.permission();
    }
    if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') return 'unknown';
    const answer = await Notification.requestPermission().catch(() => Notification.permission);
    return answer === 'default' ? 'prompt' : level(answer);
  }
  if (name === 'geolocation') {
    const geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geolocation) return 'unknown';
    return new Promise((resolve) => {
      geolocation.getCurrentPosition(
        () => resolve('granted'),
        // Only a refusal says "no": a timeout or no fix still means the location may be used.
        (error) => resolve(error.code === error.PERMISSION_DENIED ? 'denied' : 'granted'),
        { maximumAge: Infinity, timeout: 15_000 },
      );
    });
  }
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!media || typeof media.getUserMedia !== 'function') return 'unknown';
  try {
    const stream = await media.getUserMedia(name === 'camera' ? { video: true } : { audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (error) {
    // Dismissing the question leaves it unanswered ("prompt"); a refusal is "denied"; no camera or
    // microphone at all leaves the permission as the API reads it.
    const answered = await queryDevicePermission(name);
    if ((error as { name?: string })?.name === 'NotAllowedError' && answered === 'unknown') return 'denied';
    return answered;
  }
}

/**
 * Calls `onChange` whenever the device changes its answer for this permission — granted the first
 * time inside a feature, or changed in the browser's or phone's settings. Answers how to stop.
 */
export function watchDevicePermission(name: DevicePermissionName, onChange: (level: DevicePermissionLevel) => void): () => void {
  if (name === 'notifications') return () => undefined;
  let stopped = false;
  let status: PermissionStatus | null = null;
  const handle = () => { if (status && !stopped) onChange(level(status.state)); };
  void permissionStatus(name).then((answer) => {
    if (stopped || !answer || typeof answer.addEventListener !== 'function') return;
    status = answer;
    status.addEventListener('change', handle);
  });
  return () => {
    stopped = true;
    status?.removeEventListener('change', handle);
  };
}
