import { describe, expect, it } from 'vitest';
import { canUseHandyPayMode, isHandyPayApiKey, resolveHandyPayConfig, resolveWebhookSecrets, type HandyPayEnv } from './config';
import { TEST_API_KEY, TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET, TEST_WEBHOOK_SECRET_PREVIOUS } from './testkit';

const env = (overrides: HandyPayEnv = {}): HandyPayEnv => ({
  HIMMIH_PAY: TEST_LIVE_API_KEY,
  HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
  ...overrides,
});

describe('resolveHandyPayConfig', () => {
  it('reads a live key and its webhook secret', () => {
    expect(resolveHandyPayConfig(env())).toEqual({
      apiKey: TEST_LIVE_API_KEY,
      mode: 'live',
      webhookSecrets: [TEST_WEBHOOK_SECRET],
    });
  });

  it('takes the mode from the key prefix and from nothing else', () => {
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY: TEST_API_KEY }))?.mode).toBe('test');
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY: TEST_LIVE_API_KEY }))?.mode).toBe('live');
    // A secret that merely says "live" or "test" changes nothing.
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY: TEST_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET: 'hp_live_looks-like-a-live-key' }))?.mode).toBe('test');
  });

  it('puts the current webhook secret first and the previous one second', () => {
    const config = resolveHandyPayConfig(env({ HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS }));
    expect(config?.webhookSecrets).toEqual([TEST_WEBHOOK_SECRET, TEST_WEBHOOK_SECRET_PREVIOUS]);
  });

  it('is not configured by the previous secret alone: it exists only beside the current one, for a rotation', () => {
    // The owner\'s rule is that the card flow opens when the key AND the webhook secret exist. A previous
    // secret without a current one would verify the endpoint HandyPay no longer delivers to, and none of its successor.
    expect(resolveHandyPayConfig({ HIMMIH_PAY: TEST_LIVE_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS })).toBeNull();
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY_WEBHOOK_SECRET: ' \n', HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS }))).toBeNull();
  });

  it('lists a secret once when the previous one equals the current one', () => {
    const config = resolveHandyPayConfig(env({ HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET }));
    expect(config?.webhookSecrets).toEqual([TEST_WEBHOOK_SECRET]);
  });

  it('trims what a pasted secret carries around it, and nothing inside', () => {
    const config = resolveHandyPayConfig({
      HIMMIH_PAY: `  ${TEST_API_KEY}\n`,
      HIMMIH_PAY_WEBHOOK_SECRET: `\t${TEST_WEBHOOK_SECRET}\r\n`,
      HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: ' two words, sixteen+ ',
    });
    expect(config).toEqual({ apiKey: TEST_API_KEY, mode: 'test', webhookSecrets: [TEST_WEBHOOK_SECRET, 'two words, sixteen+'] });
  });

  it('is not configured by a webhook secret shorter than 16 characters (amendment A4)', () => {
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY_WEBHOOK_SECRET: 'x'.repeat(15) }))).toBeNull();
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY_WEBHOOK_SECRET: 'x'.repeat(16) }))?.webhookSecrets).toEqual(['x'.repeat(16)]);
  });

  it('hands out a configuration nobody can alter', () => {
    const config = resolveHandyPayConfig(env({ HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS }));
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config?.webhookSecrets)).toBe(true);
  });

  describe('is not configured (null) when', () => {
    it.each([
      ['there is no environment at all', {}],
      ['the key is missing', { HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET }],
      ['the key is empty', env({ HIMMIH_PAY: '' })],
      ['the key is only whitespace', env({ HIMMIH_PAY: '   \n' })],
      ['there is no webhook secret', { HIMMIH_PAY: TEST_LIVE_API_KEY }],
      ['the webhook secret is empty', env({ HIMMIH_PAY_WEBHOOK_SECRET: '' })],
      ['the webhook secret is only whitespace', env({ HIMMIH_PAY_WEBHOOK_SECRET: ' \t\n' })],
      ['both webhook secrets are blank', env({ HIMMIH_PAY_WEBHOOK_SECRET: ' ', HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: '' })],
      ['the key has another vendor prefix', env({ HIMMIH_PAY: 'sk_live_FAKE-KEY-NOT-A-REAL-CREDENTIAL' })],
      ['the prefix is upper case', env({ HIMMIH_PAY: 'HP_LIVE_FAKE-KEY-NOT-A-REAL-CREDENTIAL' })],
      ['the prefix is a third mode', env({ HIMMIH_PAY: 'hp_prod_FAKE-KEY-NOT-A-REAL-CREDENTIAL' })],
      ['the prefix lacks its closing underscore', env({ HIMMIH_PAY: 'hp_livexFAKE-KEY-NOT-A-REAL-CREDENTIAL' })],
      ['the prefix is all there is', env({ HIMMIH_PAY: 'hp_live_' })],
      ['seven characters follow the prefix', env({ HIMMIH_PAY: 'hp_live_1234567' })],
      ['the key holds a space', env({ HIMMIH_PAY: 'hp_live_FAKE KEY-NOT-A-REAL-CREDENTIAL' })],
      ['the key holds a line break', env({ HIMMIH_PAY: 'hp_live_FAKE-KEY\nNOT-A-REAL-CREDENTIAL' })],
      ['the key holds a control character', env({ HIMMIH_PAY: 'hp_live_FAKE-KEY\u0000NOT-A-REAL-CREDENTIAL' })],
      ['the key holds a letter outside ASCII', env({ HIMMIH_PAY: 'hp_live_FAKE-KÉY-NOT-A-REAL-CREDENTIAL' })],
      ['the key was pasted with its quotes', env({ HIMMIH_PAY: `"${TEST_LIVE_API_KEY}"` })],
    ])('%s', (_label, environment) => {
      expect(resolveHandyPayConfig(environment)).toBeNull();
    });

    it('a binding is not a string', () => {
      // @ts-expect-error deliberately the wrong type: a mis-declared binding must not pass for a key
      expect(resolveHandyPayConfig({ HIMMIH_PAY: 12345678901234, HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET })).toBeNull();
      // @ts-expect-error deliberately the wrong type
      expect(resolveHandyPayConfig({ HIMMIH_PAY: TEST_LIVE_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET: { value: TEST_WEBHOOK_SECRET } })).toBeNull();
    });
  });

  it('accepts exactly eight characters after the prefix', () => {
    expect(resolveHandyPayConfig(env({ HIMMIH_PAY: 'hp_test_12345678' }))?.apiKey).toBe('hp_test_12345678');
  });
});

// Amendment A4: the webhook must keep verifying deliveries after the API key was removed or rotated.
describe('resolveWebhookSecrets', () => {
  it('is independent of the API key: a key-less environment with a long secret returns the secret', () => {
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET })).toEqual([TEST_WEBHOOK_SECRET]);
    expect(resolveWebhookSecrets({ HIMMIH_PAY: 'garbage', HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET })).toEqual([TEST_WEBHOOK_SECRET]);
  });

  it('lists the current secret first and the previous one second', () => {
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET, HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS })).toEqual([
      TEST_WEBHOOK_SECRET,
      TEST_WEBHOOK_SECRET_PREVIOUS,
    ]);
  });

  it('verifies with the previous secret alone: a delivery signed before the rotation completed still counts', () => {
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS })).toEqual([TEST_WEBHOOK_SECRET_PREVIOUS]);
  });

  it('trims, and lists a secret once', () => {
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: ` ${TEST_WEBHOOK_SECRET}\n`, HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET })).toEqual([TEST_WEBHOOK_SECRET]);
  });

  it('returns [] (not configured) for a 15-character secret, for blanks, and for values that are not strings', () => {
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: 'x'.repeat(15) })).toEqual([]);
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: 'x'.repeat(15), HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: ' \n' })).toEqual([]);
    expect(resolveWebhookSecrets({})).toEqual([]);
    // @ts-expect-error deliberately the wrong type
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: { value: TEST_WEBHOOK_SECRET } })).toEqual([]);
  });

  it('counts the length after trimming', () => {
    expect(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: `   ${'x'.repeat(15)}   ` })).toEqual([]);
  });

  it('hands out a list nobody can alter', () => {
    expect(Object.isFrozen(resolveWebhookSecrets({ HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET }))).toBe(true);
  });
});

describe('isHandyPayApiKey', () => {
  it('is the same shape test the configuration applies, on an already trimmed value', () => {
    expect(isHandyPayApiKey(TEST_API_KEY)).toBe(true);
    expect(isHandyPayApiKey(TEST_LIVE_API_KEY)).toBe(true);
    expect(isHandyPayApiKey(` ${TEST_API_KEY}`)).toBe(false);
    expect(isHandyPayApiKey('hp_test_short')).toBe(false);
    expect(isHandyPayApiKey(undefined)).toBe(false);
    expect(isHandyPayApiKey(42)).toBe(false);
  });
});

describe('canUseHandyPayMode', () => {
  it('lets everyone use a live key', () => {
    expect(canUseHandyPayMode('live', false)).toBe(true);
    expect(canUseHandyPayMode('live', true)).toBe(true);
  });

  it('lets only a platform admin use a test key', () => {
    expect(canUseHandyPayMode('test', true)).toBe(true);
    expect(canUseHandyPayMode('test', false)).toBe(false);
  });

  it('takes only the boolean true for an admin', () => {
    for (const notAdmin of ['true', 1, {}, [], 'admin', null, undefined]) {
      // @ts-expect-error deliberately not a boolean: a database field read loosely must not open the test key
      expect(canUseHandyPayMode('test', notAdmin)).toBe(false);
    }
  });
});
