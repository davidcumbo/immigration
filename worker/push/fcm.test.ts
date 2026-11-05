import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fcmAccessToken, fcmMessage, forgetCachedAccessToken, parseServiceAccount, sendFcm, signAssertion, type ServiceAccount } from './fcm';

let account: ServiceAccount;
let publicKey: CryptoKey;

function toPem(der: ArrayBuffer): string {
  const base64 = btoa(String.fromCharCode(...new Uint8Array(der)));
  return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
}

function fromBase64url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  publicKey = pair.publicKey;
  account = {
    project_id: 'himmih-test',
    client_email: 'push@himmih-test.iam.gserviceaccount.com',
    private_key: toPem(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
    token_uri: 'https://oauth2.googleapis.com/token',
  };
});

afterEach(() => forgetCachedAccessToken());

describe('parseServiceAccount', () => {
  it('takes the service account file and refuses anything else', () => {
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount('not json')).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ project_id: 'x' }))).toBeNull();
    const parsed = parseServiceAccount(JSON.stringify({ project_id: 'himmih-prod', client_email: 'a@b.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nAAA\n-----END PRIVATE KEY-----\n' }));
    expect(parsed?.project_id).toBe('himmih-prod');
    expect(parsed?.token_uri).toBe('https://oauth2.googleapis.com/token');
    expect(parseServiceAccount(JSON.stringify({ project_id: 'Bad Id', client_email: 'a@b', private_key: '-----BEGIN PRIVATE KEY-----' }))).toBeNull();
  });
});

describe('signAssertion', () => {
  it('signs an hour-long RS256 assertion for the messaging scope that the key verifies', async () => {
    const jwt = await signAssertion(account, 1_700_000_000);
    const [header, payload, signature] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(fromBase64url(header)))).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(payload)));
    expect(claims).toEqual({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: account.token_uri,
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, fromBase64url(signature), new TextEncoder().encode(`${header}.${payload}`));
    expect(valid).toBe(true);
  });
});

describe('fcmAccessToken', () => {
  it('exchanges the assertion once and keeps the token until shortly before it expires', async () => {
    const calls: string[] = [];
    let now = 1_700_000_000_000;
    const deps = {
      now: () => now,
      fetch: async (url: string, init?: RequestInit) => {
        calls.push(url);
        expect(String(init?.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
        return new Response(JSON.stringify({ access_token: 'ya29.token', expires_in: 3600 }), { status: 200 });
      },
    };
    expect(await fcmAccessToken(account, deps)).toBe('ya29.token');
    expect(await fcmAccessToken(account, deps)).toBe('ya29.token');
    expect(calls).toHaveLength(1);
    now += 3600 * 1000;
    expect(await fcmAccessToken(account, deps)).toBe('ya29.token');
    expect(calls).toHaveLength(2);
  });

  it('is null when Google refuses or is unreachable', async () => {
    expect(await fcmAccessToken(account, { fetch: async () => new Response('{}', { status: 401 }) })).toBeNull();
    expect(await fcmAccessToken(account, { fetch: async () => { throw new Error('network'); } })).toBeNull();
  });
});

describe('fcmMessage', () => {
  const message = { title: 'Nova mensagem', body: 'Ana: olá', url: '/messages', notificationId: 'n1' };

  it('carries the notification, the screen to open and the platform\'s delivery hints', () => {
    expect(fcmMessage('tok', message, 'android')).toEqual({
      message: {
        token: 'tok',
        notification: { title: 'Nova mensagem', body: 'Ana: olá' },
        data: { url: '/messages', notification_id: 'n1' },
        android: { priority: 'high', notification: { sound: 'default' } },
      },
    });
    expect((fcmMessage('tok', message, 'ios') as { message: { apns: unknown } }).message.apns).toEqual({ headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } });
  });
});

describe('sendFcm', () => {
  const message = { title: 't', body: 'b', url: '/notifications', notificationId: 'n1' };
  const withToken = (send: (init?: RequestInit) => Response) => ({
    fetch: async (url: string, init?: RequestInit) => (url.endsWith('/token')
      ? new Response(JSON.stringify({ access_token: 'ya29', expires_in: 3600 }), { status: 200 })
      : send(init)),
  });

  it('sends to the project with the bearer token', async () => {
    let sent: Record<string, unknown> | null = null;
    const deps = withToken((init) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ya29');
      sent = JSON.parse(String(init?.body));
      return new Response('{"name":"projects/himmih-test/messages/1"}', { status: 200 });
    });
    expect(await sendFcm(account, 'device-token', message, 'ios', deps)).toBe('sent');
    expect((sent as unknown as { message: { token: string } }).message.token).toBe('device-token');
  });

  it('reports a dead token so the caller forgets it', async () => {
    const dead = { error: { code: 404, status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } };
    expect(await sendFcm(account, 'old', message, 'android', withToken(() => new Response(JSON.stringify(dead), { status: 404 })))).toBe('unregistered');
    const invalid = { error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ errorCode: 'INVALID_ARGUMENT' }] } };
    expect(await sendFcm(account, 'bad', message, 'android', withToken(() => new Response(JSON.stringify(invalid), { status: 400 })))).toBe('unregistered');
  });

  it('is a plain failure for anything else, and keeps nothing from a refused token', async () => {
    expect(await sendFcm(account, 'tok', message, 'ios', withToken(() => new Response('{"error":{"status":"UNAVAILABLE"}}', { status: 503 })))).toBe('failed');
    expect(await sendFcm(account, 'tok', message, 'ios', withToken(() => { throw new Error('network'); }))).toBe('failed');
    expect(await sendFcm(account, 'tok', message, 'ios', { fetch: async () => new Response('{}', { status: 500 }) })).toBe('failed');
  });
});
