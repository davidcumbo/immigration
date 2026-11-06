/**
 * `kind: "push"` on the database's event channel (worker/events/dbEvents.ts): a notification was
 * written for a member who has the native app, and this is what the phone should show.
 *
 * The trigger (migration 20261105130000) sends the notification's own title, text and screen,
 * and the member's registered devices — at most ten — in the same signed call every database
 * event uses. The Worker checks every field again (ids, lengths, the screen's path, the token's
 * alphabet), sends through Firebase (worker/push/fcm.ts) and forgets a device Firebase reports
 * gone. Nothing is read from the database here, and nothing is written to it except that
 * forgetting, through a service-role function that does only that.
 */
import { parseServiceAccount, sendFcm, type FcmEnv, type PushMessage } from '../push/fcm';

export const PUSH_EVENT_MAX_DEVICES = 10;
export const PUSH_TITLE_MAX = 120;
export const PUSH_BODY_MAX = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_TOKEN = /^[A-Za-z0-9_:.-]{32,4096}$/;
/** Not screens of the app: the API, media, the auth callbacks, the handoffs (src/native/paths.ts has the same list). */
const NOT_A_SCREEN = ['/api/', '/media/', '/private/', '/shorts-media/', '/story-media/', '/auth/', '/ads-sso', '/business-sso', '/.well-known/'];
const DEFAULT_SCREEN = '/notifications';

export interface PushDevice {
  token: string;
  platform: 'ios' | 'android';
}

export interface PushEvent {
  notificationId: string;
  userId: string;
  message: PushMessage;
  devices: PushDevice[];
}

export interface PushEventsEnv extends FcmEnv {}

export interface PushEventsDeps {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** The service-role function push_forget_token: a device Firebase says is gone. */
  forgetToken(token: string): Promise<void>;
}

export function isPushEventBody(body: unknown): boolean {
  return Boolean(body) && typeof body === 'object' && (body as { kind?: unknown }).kind === 'push';
}

/** A notification's stored link ("/messages?type=admin"), or the notifications screen. */
export function notificationScreen(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return DEFAULT_SCREEN;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f]/.test(value)) return DEFAULT_SCREEN;
  const pathname = value.split(/[?#]/)[0];
  if (NOT_A_SCREEN.some((prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix))) return DEFAULT_SCREEN;
  return value;
}

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function parsePushEvent(body: unknown): PushEvent | null {
  if (!isPushEventBody(body)) return null;
  const raw = body as Record<string, unknown>;
  if (raw.v !== 1) return null;
  const notificationId = typeof raw.notification_id === 'string' && UUID_RE.test(raw.notification_id) ? raw.notification_id.toLowerCase() : null;
  const userId = typeof raw.user_id === 'string' && UUID_RE.test(raw.user_id) ? raw.user_id.toLowerCase() : null;
  if (!notificationId || !userId || !Array.isArray(raw.tokens)) return null;
  const devices: PushDevice[] = [];
  for (const entry of raw.tokens.slice(0, PUSH_EVENT_MAX_DEVICES)) {
    if (!entry || typeof entry !== 'object') continue;
    const { token, platform } = entry as Record<string, unknown>;
    if (typeof token !== 'string' || !DEVICE_TOKEN.test(token)) continue;
    if (platform !== 'ios' && platform !== 'android') continue;
    devices.push({ token, platform });
  }
  if (devices.length === 0) return null;
  const title = clean(raw.title, PUSH_TITLE_MAX) || 'HIMMIH TRIP';
  const text = clean(raw.body, PUSH_BODY_MAX);
  return {
    notificationId,
    userId,
    message: { title, body: text, url: notificationScreen(raw.url), notificationId },
    devices,
  };
}

export interface PushOutcome {
  sent: number;
  unregistered: number;
  failed: number;
  /** Why nothing was sent, when nothing was. */
  skipped: 'no_account' | null;
}

export async function applyPushEvent(env: PushEventsEnv, event: PushEvent, deps: PushEventsDeps): Promise<PushOutcome> {
  const account = parseServiceAccount(env.FCM_SERVICE_ACCOUNT);
  if (!account) return { sent: 0, unregistered: 0, failed: 0, skipped: 'no_account' };
  const outcome: PushOutcome = { sent: 0, unregistered: 0, failed: 0, skipped: null };
  await Promise.all(event.devices.map(async (device) => {
    const result = await sendFcm(account, device.token, event.message, device.platform, { fetch: deps.fetch });
    outcome[result] += 1;
    if (result === 'unregistered') {
      try {
        await deps.forgetToken(device.token);
      } catch {
        // Forgotten next time Firebase says so; nothing is sent to it meanwhile that matters.
      }
    }
  }));
  return outcome;
}
