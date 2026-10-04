import { describe, expect, it } from 'vitest';
import { createSessionCodec, readCookie, timingSafeEqual } from './core';
import { adsSessionCodec, csrfTokenFor, openSession } from '../ads/session';
import { businessSessionCodec } from '../business/session';

/**
 * Sealed by the ORIGINAL worker/ads/session.ts (before the SSO core was shared) with this secret.
 * If this stops opening, every advertiser signed in today would be signed out by the deploy.
 */
const FIXTURE_SECRET = 'ads-compat-fixture-secret-0123456789abcdef';
const FIXTURE_COOKIE = 'YrF0Yh9VN50Iksh5htQfbG0cPcpwYr15v0V-67fQZPSHlova0z8EUEqDJMKSiY1lU-lyDJghR5pjGhH__av0TBwAmM50aDn0QDlClafHrCLusND12OymUY4z8uJvX3XllIFPCLewYoL7oVRF14Qn5QyxSFA1AEfNmGGaJ2IenSLZI7auyWKL7t1zxuVjJzHVPjarEeOJx-oi96VPMBfOUbv6kjj7VjoDaCep_iS9279Sv7fJW3aZWjInXqyy';
const FIXTURE_CSRF = 'XJ4BwzJoC0RcRvR1qOVkNZs31WAgU66MPoV5KAFxGmQ';

describe('shared SSO core', () => {
  it('still opens an Ads cookie sealed by the original implementation, with the same CSRF token', async () => {
    const session = await openSession(FIXTURE_COOKIE, FIXTURE_SECRET, 1_800_000_000);
    expect(session).toMatchObject({ uid: '11111111-1111-4111-8111-111111111111', sid: 'fixture-session-id-01', at: 'fixture-access' });
    expect(await csrfTokenFor(session!, FIXTURE_SECRET)).toBe(FIXTURE_CSRF);
  });

  it('keeps product sessions apart: a cookie sealed for one product never opens in another', async () => {
    const session = adsSessionCodec.create('u', 'a', 'r', 4_102_444_800);
    const adsCookie = await adsSessionCodec.seal(session, FIXTURE_SECRET);
    const businessCookie = await businessSessionCodec.seal(session, FIXTURE_SECRET);
    expect(await businessSessionCodec.open(adsCookie, FIXTURE_SECRET)).toBeNull();
    expect(await adsSessionCodec.open(businessCookie, FIXTURE_SECRET)).toBeNull();
    expect(await businessSessionCodec.open(businessCookie, FIXTURE_SECRET)).toMatchObject({ uid: 'u' });
    // CSRF tokens are product-bound too.
    expect(await businessSessionCodec.csrfTokenFor(session, FIXTURE_SECRET)).not.toBe(await adsSessionCodec.csrfTokenFor(session, FIXTURE_SECRET));
  });

  it('emits host-only, HttpOnly, Secure, SameSite=Strict cookies and never a Domain attribute', () => {
    for (const codec of [adsSessionCodec, businessSessionCodec]) {
      const header = codec.cookie('v', 60);
      expect(header).toMatch(/^__Host-himmih_[a-z]+=v; Path=\/; Max-Age=60; HttpOnly; Secure; SameSite=Strict$/);
      expect(header).not.toMatch(/Domain=/i);
      expect(codec.clearCookie()).toContain('Max-Age=0');
    }
    expect(businessSessionCodec.cookieName).toBe('__Host-himmih_business');
  });

  it('refuses a cookie name without the __Host- prefix', () => {
    expect(() => createSessionCodec({ cookieName: 'himmih_x', salt: 's', aad: 'a', maxAgeSeconds: 1 })).toThrow();
  });

  it('expires sessions at their absolute lifetime', async () => {
    const session = businessSessionCodec.create('u', 'a', 'r', 100, 1000);
    const sealed = await businessSessionCodec.seal(session, FIXTURE_SECRET);
    expect(await businessSessionCodec.open(sealed, FIXTURE_SECRET, 1000 + businessSessionCodec.maxAgeSeconds - 1)).not.toBeNull();
    expect(await businessSessionCodec.open(sealed, FIXTURE_SECRET, 1000 + businessSessionCodec.maxAgeSeconds)).toBeNull();
  });

  it('reads cookies by exact name and treats duplicates as absent', () => {
    expect(readCookie('a=1; __Host-himmih_business=x', '__Host-himmih_business')).toBe('x');
    expect(readCookie('__Host-himmih_business=x; __Host-himmih_business=y', '__Host-himmih_business')).toBeNull();
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
  });
});
