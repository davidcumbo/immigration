/**
 * Firebase Cloud Messaging, HTTP v1 — how the Worker reaches a phone (docs/mobile-app.md).
 *
 * One channel for both platforms: Android natively, iOS through Firebase's APNs relay (Apple's
 * own API needs HTTP/2, which a Worker's fetch does not speak). The credential is a Firebase
 * service account, kept as ONE secret, FCM_SERVICE_ACCOUNT (the JSON file as given); its RSA key
 * signs a short-lived JWT that Google exchanges for an access token, cached in the isolate until
 * a minute before it expires. Nothing of the key leaves the Worker.
 *
 * A message carries the notification's own title and text and the screen to open — the same
 * words the member sees in the app — and nothing more. Google answers UNREGISTERED for a token
 * whose app was removed; the caller then forgets it (worker/events/pushEvents.ts).
 */

export interface FcmEnv {
  /** The Firebase service account JSON (project_id, client_email, private_key). Absent: no push. */
  FCM_SERVICE_ACCOUNT?: string;
}

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

export interface PushMessage {
  title: string;
  body: string;
  /** A path of the app to open on tap ("/notifications"), already checked by the caller. */
  url: string;
  notificationId: string;
}

export type SendOutcome = 'sent' | 'unregistered' | 'failed';

export interface FcmDeps {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
}

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FCM_SEND = (project: string) => `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`;
const TIMEOUT_MS = 10_000;
/** Google issues hour-long tokens; renewed this long before they expire. */
const TOKEN_MARGIN_SECONDS = 60;
const JWT_LIFETIME_SECONDS = 3600;

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const { project_id, client_email, private_key, token_uri } = parsed;
    if (typeof project_id !== 'string' || !/^[a-z0-9-]{4,64}$/.test(project_id)) return null;
    if (typeof client_email !== 'string' || !client_email.includes('@')) return null;
    if (typeof private_key !== 'string' || !private_key.includes('-----BEGIN PRIVATE KEY-----')) return null;
    const uri = typeof token_uri === 'string' && /^https:\/\//.test(token_uri) ? token_uri : DEFAULT_TOKEN_URI;
    return { project_id, client_email, private_key, token_uri: uri };
  } catch {
    return null;
  }
}

function base64url(bytes: ArrayBuffer | Uint8Array | string): string {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return crypto.subtle.importKey('pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

/** The signed assertion Google exchanges for an access token (RS256, one hour). */
export async function signAssertion(account: ServiceAccount, nowSeconds: number): Promise<string> {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: account.client_email,
    scope: SCOPE,
    aud: account.token_uri,
    iat: nowSeconds,
    exp: nowSeconds + JWT_LIFETIME_SECONDS,
  }));
  const key = await importPrivateKey(account.private_key);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64url(signature)}`;
}

interface CachedToken {
  forEmail: string;
  value: string;
  expiresAt: number;
}

let cached: CachedToken | null = null;

/** Test seam. */
export function forgetCachedAccessToken(): void {
  cached = null;
}

export async function fcmAccessToken(account: ServiceAccount, deps: FcmDeps): Promise<string | null> {
  const nowMs = (deps.now ?? Date.now)();
  if (cached && cached.forEmail === account.client_email && cached.expiresAt > nowMs) return cached.value;
  const assertion = await signAssertion(account, Math.floor(nowMs / 1000));
  const form = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion });
  let response: Response;
  try {
    response = await deps.fetch(account.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
  if (!body || typeof body.access_token !== 'string') return null;
  const lifetime = typeof body.expires_in === 'number' ? body.expires_in : JWT_LIFETIME_SECONDS;
  cached = { forEmail: account.client_email, value: body.access_token, expiresAt: nowMs + (lifetime - TOKEN_MARGIN_SECONDS) * 1000 };
  return body.access_token;
}

/** The v1 message for one device. Exported for the tests; the shape is the contract with the phone. */
export function fcmMessage(deviceToken: string, message: PushMessage, platform: 'ios' | 'android'): Record<string, unknown> {
  const data = { url: message.url, notification_id: message.notificationId };
  return {
    message: {
      token: deviceToken,
      notification: { title: message.title, body: message.body },
      data,
      ...(platform === 'android'
        ? { android: { priority: 'high', notification: { sound: 'default' } } }
        : { apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } } }),
    },
  };
}

/** Errors Google reports for a token that will never work again. */
const DEAD_TOKEN_CODES = new Set(['UNREGISTERED', 'INVALID_ARGUMENT']);

function errorCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: { details?: unknown; status?: unknown } }).error;
  if (!error) return null;
  const details = Array.isArray(error.details) ? error.details : [];
  for (const detail of details) {
    const code = (detail as { errorCode?: unknown })?.errorCode;
    if (typeof code === 'string') return code;
  }
  return typeof error.status === 'string' ? error.status : null;
}

export async function sendFcm(account: ServiceAccount, deviceToken: string, message: PushMessage, platform: 'ios' | 'android', deps: FcmDeps): Promise<SendOutcome> {
  const accessToken = await fcmAccessToken(account, deps);
  if (!accessToken) return 'failed';
  let response: Response;
  try {
    response = await deps.fetch(FCM_SEND(account.project_id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(fcmMessage(deviceToken, message, platform)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return 'failed';
  }
  if (response.ok) return 'sent';
  const body = await response.json().catch(() => null);
  if (response.status === 401) cached = null;
  const code = errorCode(body);
  if (response.status === 404 || (code !== null && DEAD_TOKEN_CODES.has(code))) return 'unregistered';
  return 'failed';
}
