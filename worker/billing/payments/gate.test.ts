import { describe, expect, it } from 'vitest';
import { TEST_API_KEY, TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET, TEST_WEBHOOK_SECRET_PREVIOUS } from '../handypay/testkit';
import { ADS_RETURN_TARGET, returnTargetFor, returnUrls, workerCardVerdict, type ReturnTarget } from './gate';

const CHECKOUT = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const MAIN: ReturnTarget = { origin: 'https://immitrip.com', path: '/credits' };

describe('returnTargetFor (D24: the member comes back to the origin they left from)', () => {
  it.each([
    ['https://immitrip.com/api/credits/checkout', 'https://immitrip.com'],
    ['https://www.immitrip.com/api/billing/subscribe', 'https://www.immitrip.com'],
    ['https://immitrip.com:443/api/x', 'https://immitrip.com'],
    ['https://IMMITRIP.COM/api/x', 'https://immitrip.com'],
  ])('%s -> %s/credits', (url, origin) => {
    expect(returnTargetFor(new URL(url))).toEqual({ origin, path: '/credits' });
  });

  it.each([
    ['plain http', 'http://immitrip.com/api/x'],
    ['the Ads host (it has its own fixed target)', 'https://ads.immitrip.com/api/x'],
    ['a Pages preview', 'https://immi7.pages.dev/api/x'],
    ['a branch preview', 'https://abc123.immi7.pages.dev/api/x'],
    ['localhost', 'http://localhost:5173/api/x'],
    ['localhost over https', 'https://localhost/api/x'],
    ['a look-alike suffix', 'https://immitrip.com.evil.example/api/x'],
    ['a look-alike prefix', 'https://evilimmitrip.com/api/x'],
    ['another subdomain', 'https://staging.immitrip.com/api/x'],
    ['userinfo that names the real host', 'https://immitrip.com@evil.example/api/x'],
    ['a non-default port', 'https://immitrip.com:8443/api/x'],
    ['an IP address', 'https://127.0.0.1/api/x'],
    ['the api host of the Worker', 'https://immigration.workers.dev/api/x'],
  ])('refuses %s: card is unavailable there', (_label, url) => {
    expect(returnTargetFor(new URL(url))).toBeNull();
  });

  it('never returns the Ads target', () => {
    expect(returnTargetFor(new URL('https://ads.immitrip.com/billing'))).toBeNull();
  });
});

describe('ADS_RETURN_TARGET', () => {
  it('is the constant the Ads app returns to', () => {
    expect(ADS_RETURN_TARGET).toEqual({ origin: 'https://ads.immitrip.com', path: '/billing' });
    expect(Object.isFrozen(ADS_RETURN_TARGET)).toBe(true);
  });
});

describe('returnUrls', () => {
  it('builds both URLs as strings: origin, path, the payment word and the checkout id', () => {
    expect(returnUrls(MAIN, CHECKOUT)).toEqual({
      successUrl: `https://immitrip.com/credits?payment=return&checkout=${CHECKOUT}`,
      cancelUrl: `https://immitrip.com/credits?payment=cancelled&checkout=${CHECKOUT}`,
    });
  });

  it('serves the Ads app on its own host and path', () => {
    expect(returnUrls(ADS_RETURN_TARGET, CHECKOUT).successUrl).toBe(`https://ads.immitrip.com/billing?payment=return&checkout=${CHECKOUT}`);
  });

  it('keeps the www origin the member was on', () => {
    expect(returnUrls({ origin: 'https://www.immitrip.com', path: '/credits' }, CHECKOUT).cancelUrl).toBe(`https://www.immitrip.com/credits?payment=cancelled&checkout=${CHECKOUT}`);
  });

  it.each([
    ['empty', ''],
    ['not a uuid', 'abc'],
    ['a session id', 'cs_test_bZM1pgbnVRLRmTD6bpNWRO15EHu1iJLgpwaJlybDBkNLrWzhrszmzi1Tia'],
    ['a uuid with a trailing parameter', `${CHECKOUT}&payment=return&x=1`],
    ['a uuid with a path', `${CHECKOUT}/../../x`],
    ['a uuid with a line break', `${CHECKOUT}\n`],
    ['a uuid with a fragment', `${CHECKOUT}#a`],
    ['a uuid with a space', ` ${CHECKOUT}`],
    ['a uuid one character short', CHECKOUT.slice(1)],
    ['not text', 12345],
  ])('refuses a checkout id that is %s: it would let a caller add a parameter or change where the member lands', (_label, id) => {
    // @ts-expect-error deliberately outside the string type for the last case
    expect(() => returnUrls(MAIN, id)).toThrow(TypeError);
  });

  it('accepts an upper-case uuid as it is', () => {
    expect(returnUrls(MAIN, CHECKOUT.toUpperCase()).successUrl).toContain(`checkout=${CHECKOUT.toUpperCase()}`);
  });
});

describe('workerCardVerdict (the Worker half of D08)', () => {
  const live = { HIMMIH_PAY: TEST_LIVE_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET };
  const test = { HIMMIH_PAY: TEST_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET };

  it('opens for a live key on an allowed origin, whoever the caller is', () => {
    const verdict = workerCardVerdict(live, MAIN, false);
    expect(verdict).toMatchObject({ open: true, livemode: true, target: MAIN });
    if (verdict.open) expect(verdict.config.mode).toBe('live');
  });

  it('opens for a test key only for a platform admin, and says it is not live', () => {
    expect(workerCardVerdict(test, MAIN, true)).toMatchObject({ open: true, livemode: false });
    expect(workerCardVerdict(test, MAIN, false)).toEqual({ open: false, reason: 'test_key', status: 409 });
  });

  it('is closed with 503 when the Worker is not configured', () => {
    expect(workerCardVerdict({}, MAIN, true)).toEqual({ open: false, reason: 'not_configured', status: 503 });
    expect(workerCardVerdict({ HIMMIH_PAY: TEST_LIVE_API_KEY }, MAIN, true)).toMatchObject({ open: false, reason: 'not_configured' });
    expect(workerCardVerdict({ HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET }, MAIN, true)).toMatchObject({ open: false, reason: 'not_configured' });
    expect(workerCardVerdict({ HIMMIH_PAY: 'sk_live_not_a_handypay_key_at_all', HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET }, MAIN, true)).toMatchObject({ open: false });
  });

  it('is closed when only the previous webhook secret exists: the endpoint in use could not be verified', () => {
    expect(workerCardVerdict({ HIMMIH_PAY: TEST_LIVE_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS }, MAIN, true)).toMatchObject({ open: false, reason: 'not_configured' });
  });

  it('is closed with 409 on an origin that is not allowed, even for an admin with a live key', () => {
    expect(workerCardVerdict(live, null, true)).toEqual({ open: false, reason: 'origin', status: 409 });
  });

  it('checks the configuration first: an unconfigured Worker is 503 whatever the origin', () => {
    expect(workerCardVerdict({}, null, false)).toMatchObject({ reason: 'not_configured', status: 503 });
  });

  it.each([0, 1, 'true', 'admin', null, undefined, {}])('treats %j as "not an admin": only the boolean true opens a test key', (flag) => {
    // @ts-expect-error deliberately not a boolean: the flag comes from a database answer
    expect(workerCardVerdict(test, MAIN, flag)).toMatchObject({ open: false, reason: 'test_key' });
  });

  it('opens for the Ads target too', () => {
    expect(workerCardVerdict(live, ADS_RETURN_TARGET, false)).toMatchObject({ open: true, target: ADS_RETURN_TARGET });
  });
});
