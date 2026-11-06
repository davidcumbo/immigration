import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { forgetCachedAccessToken } from '../push/fcm';
import { applyPushEvent, isPushEventBody, notificationScreen, parsePushEvent } from './pushEvents';

const TOKEN_A = 'dGhpcy1pcy1hLXZhbGlkLWxvb2tpbmctZmNtLXRva2Vu:APA91bA';
const TOKEN_B = 'dGhpcy1pcy1hLXZhbGlkLWxvb2tpbmctZmNtLXRva2Vu:APA91bB';
const EVENT = {
  v: 1,
  kind: 'push',
  notification_id: '11111111-1111-4111-8111-111111111111',
  user_id: '22222222-2222-4222-8222-222222222222',
  title: '  Nova   mensagem ',
  body: 'Ana: olá\n\ncomo estás?',
  url: '/messages?type=direct',
  tokens: [{ token: TOKEN_A, platform: 'ios' }, { token: TOKEN_B, platform: 'android' }, { token: 'short', platform: 'ios' }, { token: TOKEN_A, platform: 'web' }],
};

let serviceAccount: string;
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  const der = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(der)))}\n-----END PRIVATE KEY-----\n`;
  serviceAccount = JSON.stringify({ project_id: 'himmih-test', client_email: 'push@himmih-test.iam.gserviceaccount.com', private_key: pem });
});
afterEach(() => forgetCachedAccessToken());

describe('parsePushEvent', () => {
  it('keeps the valid devices, tidies the text and checks the screen', () => {
    expect(isPushEventBody(EVENT)).toBe(true);
    expect(isPushEventBody({ kind: 'session_pulse' })).toBe(false);
    const event = parsePushEvent(EVENT);
    expect(event).toEqual({
      notificationId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      message: { title: 'Nova mensagem', body: 'Ana: olá como estás?', url: '/messages?type=direct', notificationId: '11111111-1111-4111-8111-111111111111' },
      devices: [{ token: TOKEN_A, platform: 'ios' }, { token: TOKEN_B, platform: 'android' }],
    });
  });

  it('refuses a malformed event and one with no usable device', () => {
    expect(parsePushEvent({ ...EVENT, v: 2 })).toBeNull();
    expect(parsePushEvent({ ...EVENT, user_id: 'me' })).toBeNull();
    expect(parsePushEvent({ ...EVENT, tokens: [] })).toBeNull();
    expect(parsePushEvent({ ...EVENT, tokens: [{ token: 'short', platform: 'ios' }] })).toBeNull();
    expect(parsePushEvent({ ...EVENT, tokens: 'x' })).toBeNull();
    expect(parsePushEvent(null)).toBeNull();
  });

  it('caps the devices and the text', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ token: `${TOKEN_A}${i}`, platform: 'ios' }));
    const event = parsePushEvent({ ...EVENT, tokens: many, title: 't'.repeat(300), body: 'b'.repeat(900) });
    expect(event?.devices).toHaveLength(10);
    expect(event?.message.title).toHaveLength(120);
    expect(event?.message.body).toHaveLength(500);
    expect(parsePushEvent({ ...EVENT, title: '' })?.message.title).toBe('HIMMIH TRIP');
  });
});

describe('notificationScreen', () => {
  it('opens the stored screen, or the notifications list for anything that is not one', () => {
    expect(notificationScreen('/post/1')).toBe('/post/1');
    expect(notificationScreen('/messages?type=admin')).toBe('/messages?type=admin');
    for (const value of [null, '', 'https://immitrip.com/post/1', '//evil.example', '/api/x', '/media/x.jpg', '/auth/callback', '/ads-sso', '/x\u0000y', 'a'.repeat(600)]) {
      expect(notificationScreen(value), String(value)).toBe('/notifications');
    }
  });
});

describe('applyPushEvent', () => {
  const event = parsePushEvent(EVENT)!;

  it('does nothing without a Firebase account', async () => {
    const outcome = await applyPushEvent({}, event, { fetch: async () => { throw new Error('never'); }, forgetToken: async () => undefined });
    expect(outcome).toEqual({ sent: 0, unregistered: 0, failed: 0, skipped: 'no_account' });
  });

  it('sends to every device and forgets the ones Firebase reports gone', async () => {
    const forgotten: string[] = [];
    const sentTo: string[] = [];
    const outcome = await applyPushEvent({ FCM_SERVICE_ACCOUNT: serviceAccount }, event, {
      fetch: async (url, init) => {
        if (url.endsWith('/token')) return new Response(JSON.stringify({ access_token: 'ya29', expires_in: 3600 }), { status: 200 });
        const { message } = JSON.parse(String(init?.body)) as { message: { token: string } };
        sentTo.push(message.token);
        if (message.token === TOKEN_B) return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
        return new Response('{"name":"x"}', { status: 200 });
      },
      forgetToken: async (token) => { forgotten.push(token); },
    });
    expect(outcome).toEqual({ sent: 1, unregistered: 1, failed: 0, skipped: null });
    expect(sentTo.sort()).toEqual([TOKEN_A, TOKEN_B].sort());
    expect(forgotten).toEqual([TOKEN_B]);
  });
});
