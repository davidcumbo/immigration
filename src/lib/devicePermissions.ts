import { nativeBridge } from './nativeBridge';

/**
 * What the device allows this app (Settings › Permissões do dispositivo): read, never asked for.
 * The camera, microphone and location come from the Permissions API, which the phone's WebView
 * and the browser both answer when they can; the notifications come from the phone (the push
 * bridge) or from the browser's own Notification permission. 'unknown' is an honest answer —
 * the screen then says the device's settings have the last word.
 */

export type DevicePermissionName = 'camera' | 'microphone' | 'geolocation' | 'notifications';
export type DevicePermissionLevel = 'granted' | 'denied' | 'prompt' | 'unknown';

function level(state: string | undefined): DevicePermissionLevel {
  return state === 'granted' || state === 'denied' || state === 'prompt' ? state : 'unknown';
}

export async function queryDevicePermission(name: DevicePermissionName): Promise<DevicePermissionLevel> {
  if (name === 'notifications') {
    const bridge = nativeBridge();
    if (bridge) return bridge.push.permission();
    if (typeof Notification === 'undefined') return 'unknown';
    return Notification.permission === 'default' ? 'prompt' : level(Notification.permission);
  }
  try {
    const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
    if (!permissions || typeof permissions.query !== 'function') return 'unknown';
    const status = await permissions.query({ name } as PermissionDescriptor);
    return level(status.state);
  } catch {
    return 'unknown';
  }
}
