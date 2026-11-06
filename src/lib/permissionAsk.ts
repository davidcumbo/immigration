import { nativeBridge } from './nativeBridge';
import { queryDevicePermission, type DevicePermissionName } from './devicePermissions';

/**
 * The one way the platform asks the device for the camera, the microphone, the location or the
 * notifications (the owner, 2026-11-06: no question may say only "immitrip.com"). On the web the
 * browser's own question names the address and nothing can change it, so HIMMIH TRIP asks first, in
 * its own name and with its logo (PermissionAskDialog), and the browser confirms after "Continuar".
 * In the native app the system's question already carries the app's name: nothing is added.
 *
 * What the member allowed is remembered on this device (the owner: "devem permanecer ativos quando o
 * usuário já ativou e não pedir mais"): HIMMIH TRIP never asks again for it. The browser keeps its own
 * answer — Safari on an iPhone forgets it after the visit unless the site is set to Allow, and no page
 * can store that for the browser.
 */

export type PermissionAsk = DevicePermissionName | 'camera+microphone';
/**
 * What the device is asked for, when it is not the usual reason Settings names: the question then says why (the
 * bank-transfer evidence: the location and a selfie that confirm the payment).
 */
export type PermissionAskContext = 'transfer-evidence';
export interface PendingAsk { ask: PermissionAsk; context?: PermissionAskContext; answer: (go: boolean) => void }

const STORE_KEY = 'himmih-device-permissions-allowed';
let showAsk: ((pending: PendingAsk | null) => void) | null = null;
let queue: Promise<unknown> = Promise.resolve();

export function permissionParts(ask: PermissionAsk): DevicePermissionName[] {
  return ask === 'camera+microphone' ? ['camera', 'microphone'] : [ask];
}

function remembered(): Set<DevicePermissionName> {
  try {
    const value = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]');
    return new Set(Array.isArray(value) ? value : []);
  } catch {
    return new Set();
  }
}

function writeRemembered(names: Set<DevicePermissionName>) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify([...names])); } catch { /* private mode: asked again next time */ }
}

/** Whether the member allowed this on this device (through HIMMIH TRIP's question or Settings). */
export function permissionRemembered(name: DevicePermissionName): boolean {
  return remembered().has(name);
}

/** Records what the device answered: allowed is kept, a refusal is forgotten. */
export function rememberPermission(name: DevicePermissionName, allowed: boolean) {
  const names = remembered();
  if (allowed) names.add(name); else names.delete(name);
  writeRemembered(names);
}

/**
 * Mounted once by each app's question (PermissionAskDialog on immitrip.com, src/transferEvidence/PermissionAskHost.tsx in
 * HIMMIH Ads and HIMMIH Business); without one (tests) the browser asks alone.
 */
export function setPermissionAskHost(host: (pending: PendingAsk | null) => void): () => void {
  showAsk = host;
  return () => { if (showAsk === host) showAsk = null; };
}

/**
 * Resolves true when the feature may ask the device now. HIMMIH TRIP's question opens only when the
 * browser would ask and the member has not allowed it here before; one question at a time.
 */
export function askBeforeDevice(ask: PermissionAsk, context?: PermissionAskContext): Promise<boolean> {
  const turn = queue.then(async () => {
    if (nativeBridge() || !showAsk) return true;
    const parts = permissionParts(ask);
    const levels = await Promise.all(parts.map(queryDevicePermission));
    // Already allowed, or already refused: the browser will not ask, so neither does HIMMIH TRIP.
    if (levels.every((level) => level === 'granted') || levels.some((level) => level === 'denied')) return true;
    if (parts.every(permissionRemembered)) return true;
    const host = showAsk;
    return new Promise<boolean>((resolve) => {
      host({
        ask,
        ...(context ? { context } : {}),
        answer: (go) => {
          host(null);
          resolve(go);
        },
      });
    });
  });
  queue = turn.catch(() => undefined);
  return turn;
}

const notNow = () => new DOMException('The member chose "Agora não".', 'NotAllowedError');

/** getUserMedia behind HIMMIH TRIP's question; "Agora não" rejects as a refusal (NotAllowedError) would. */
export async function requestUserMedia(constraints: MediaStreamConstraints, context?: PermissionAskContext): Promise<MediaStream> {
  const ask: PermissionAsk = constraints.video && constraints.audio ? 'camera+microphone' : constraints.video ? 'camera' : 'microphone';
  if (!(await askBeforeDevice(ask, context))) throw notNow();
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    for (const name of permissionParts(ask)) rememberPermission(name, true);
    return stream;
  } catch (error) {
    if ((error as { name?: string })?.name === 'NotAllowedError') for (const name of permissionParts(ask)) rememberPermission(name, false);
    throw error;
  }
}

/** getCurrentPosition behind HIMMIH TRIP's question; "Agora não" answers as a refusal (PERMISSION_DENIED). */
export function requestCurrentPosition(
  success: PositionCallback, failure?: PositionErrorCallback | null, options?: PositionOptions, context?: PermissionAskContext,
) {
  void askBeforeDevice('geolocation', context).then((go) => {
    if (!go) {
      failure?.({ code: 1, message: 'not now', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => { rememberPermission('geolocation', true); success(position); },
      (error) => { if (error.code === error.PERMISSION_DENIED) rememberPermission('geolocation', false); failure?.(error); },
      options,
    );
  });
}

/** Notification.requestPermission behind HIMMIH TRIP's question; "Agora não" leaves it unanswered. */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!(await askBeforeDevice('notifications'))) return Notification.permission;
  const answer = await Notification.requestPermission().catch(() => Notification.permission);
  if (answer !== 'default') rememberPermission('notifications', answer === 'granted');
  return answer;
}
