/**
 * Push notifications on the phone (@capacitor/push-notifications), with the Worker as the only
 * sender (worker/push/). The device's token is handed to the Worker for the signed-in member
 * and forgotten on sign-out; a tapped notification opens the screen it names, after the same
 * path check every link gets (src/native/paths.ts). The payload is never trusted for more.
 *
 * Permission is asked once, when the first session of this install begins — not at launch, and
 * never again if refused; the system settings are the way back. The session's token is read
 * through freshAccessToken at the moment of each call (src/lib/freshAccessToken.ts), as every
 * Worker call on the platform reads it.
 */
import { PushNotifications, type ActionPerformed, type Token } from '@capacitor/push-notifications';
import { freshAccessToken } from '../lib/freshAccessToken';
import { platformUrl } from '../lib/platform';
import { emitOpenPath, type NativePlatform, type NativePush } from '../lib/nativeBridge';
import { screenPath } from './paths';

export const PUSH_REGISTER_ROUTE = '/api/push/register';
export const PUSH_FORGET_ROUTE = '/api/push/forget';

interface PushState {
  /** The device token, once the phone has one. */
  token: string | null;
  /** The member waiting for a device token to register. */
  pendingUserId: string | null;
  /** "<device token>:<member>" once the Worker has it. */
  registeredFor: string | null;
}

async function post(route: string, accessToken: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const response = await fetch(platformUrl(route), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function startPush(platform: NativePlatform, appVersion: string): NativePush {
  const state: PushState = { token: null, pendingUserId: null, registeredFor: null };

  const registerWithWorker = async (userId: string) => {
    if (!state.token) {
      state.pendingUserId = userId;
      return;
    }
    const key = `${state.token}:${userId}`;
    if (state.registeredFor === key) return;
    const accessToken = await freshAccessToken(userId);
    if (!accessToken) return;
    if (await post(PUSH_REGISTER_ROUTE, accessToken, { token: state.token, platform, app_version: appVersion })) state.registeredFor = key;
  };

  void PushNotifications.addListener('registration', ({ value }: Token) => {
    state.token = value;
    const pending = state.pendingUserId;
    state.pendingUserId = null;
    if (pending) void registerWithWorker(pending);
  });
  void PushNotifications.addListener('registrationError', (error) => {
    console.warn('push: registration failed', (error as { error?: string })?.error);
  });
  void PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }: ActionPerformed) => {
    const path = screenPath((notification.data as { url?: unknown } | undefined)?.url);
    emitOpenPath(path ?? '/notifications');
  });

  return {
    async register(userId) {
      try {
        let { receive } = await PushNotifications.checkPermissions();
        if (receive === 'prompt' || receive === 'prompt-with-rationale') ({ receive } = await PushNotifications.requestPermissions());
        if (receive !== 'granted') return;
        await PushNotifications.register();
        await registerWithWorker(userId);
      } catch (error) {
        console.warn('push: not registered', (error as Error)?.message);
      }
    },
    async forget() {
      state.pendingUserId = null;
      state.registeredFor = null;
      if (!state.token) return;
      const accessToken = await freshAccessToken();
      if (!accessToken) return;
      await post(PUSH_FORGET_ROUTE, accessToken, { token: state.token });
    },
    async permission() {
      try {
        const { receive } = await PushNotifications.checkPermissions();
        return receive === 'granted' ? 'granted' : receive === 'denied' ? 'denied' : 'prompt';
      } catch {
        return 'unknown';
      }
    },
  };
}
