import { describe, expect, it } from 'vitest';
import { CONSOLE_LINK_MAX_AGE_SECONDS, consoleLinkSecrets, signConsoleLink, verifyConsoleLink } from './link';

const SECRET = 'console-link-secret-0123456789abcdef-0123456789';
const PREVIOUS = 'previous-link-secret-0123456789abcdef-012345678';
const LINK = { host: 'k3x9-test.immitrip.com', email: 'ana@example.com' };
const REQUEST = { method: 'POST', path: '/api/auth/console-signin' };
const NOW = 1_800_000_000;

describe('console link', () => {
  it('round-trips the identity for exactly the request it was signed for', async () => {
    const value = await signConsoleLink(SECRET, LINK, REQUEST, NOW);
    expect(await verifyConsoleLink(value, [SECRET], REQUEST, NOW)).toEqual(LINK);
    expect(await verifyConsoleLink(value, [SECRET], { ...REQUEST, path: '/api/auth/signin' }, NOW)).toBeNull();
    expect(await verifyConsoleLink(value, [SECRET], { ...REQUEST, method: 'GET' }, NOW)).toBeNull();
  });

  it('expires after a minute, in both directions', async () => {
    const value = await signConsoleLink(SECRET, LINK, REQUEST, NOW);
    expect(await verifyConsoleLink(value, [SECRET], REQUEST, NOW + CONSOLE_LINK_MAX_AGE_SECONDS)).toEqual(LINK);
    expect(await verifyConsoleLink(value, [SECRET], REQUEST, NOW + CONSOLE_LINK_MAX_AGE_SECONDS + 1)).toBeNull();
    expect(await verifyConsoleLink(value, [SECRET], REQUEST, NOW - CONSOLE_LINK_MAX_AGE_SECONDS - 1)).toBeNull();
  });

  it('refuses another secret, and any edit to the identity', async () => {
    const value = await signConsoleLink(SECRET, LINK, REQUEST, NOW);
    expect(await verifyConsoleLink(value, [PREVIOUS], REQUEST, NOW)).toBeNull();
    const parts = value.split('.');
    const otherEmail = btoa('boss@example.com').replace(/=+$/, '');
    expect(await verifyConsoleLink([parts[0], parts[1], parts[2], otherEmail, parts[4]].join('.'), [SECRET], REQUEST, NOW)).toBeNull();
    const otherTime = String(NOW + 1);
    expect(await verifyConsoleLink([parts[0], otherTime, parts[2], parts[3], parts[4]].join('.'), [SECRET], REQUEST, NOW)).toBeNull();
  });

  it('accepts the previous secret during a rotation', async () => {
    const value = await signConsoleLink(PREVIOUS, LINK, REQUEST, NOW);
    expect(await verifyConsoleLink(value, consoleLinkSecrets({ CONSOLE_LINK_SECRET: SECRET, CONSOLE_LINK_SECRET_PREVIOUS: PREVIOUS }), REQUEST, NOW)).toEqual(LINK);
  });

  it('ignores secrets too short to be real, and refuses with none', async () => {
    expect(consoleLinkSecrets({ CONSOLE_LINK_SECRET: 'short' })).toEqual([]);
    const value = await signConsoleLink(SECRET, LINK, REQUEST, NOW);
    expect(await verifyConsoleLink(value, [], REQUEST, NOW)).toBeNull();
    await expect(signConsoleLink('short', LINK, REQUEST, NOW)).rejects.toThrow();
  });

  it('never throws on garbage', async () => {
    for (const value of [null, '', 'v1', 'v1.x.y.z.w', 'v2.1.a.b.c', `v1.${NOW}.%%%.***.!!!`, 'a'.repeat(2000)]) {
      expect(await verifyConsoleLink(value, [SECRET], REQUEST, NOW)).toBeNull();
    }
  });

  it('refuses to sign a malformed identity', async () => {
    await expect(signConsoleLink(SECRET, { ...LINK, email: 'Ana@Example.com' }, REQUEST, NOW)).rejects.toThrow();
    await expect(signConsoleLink(SECRET, { ...LINK, host: 'not a host' }, REQUEST, NOW)).rejects.toThrow();
  });
});
