import { describe, expect, it } from 'vitest';
import {
  PROVIDER_COOLDOWN_MAX_MS,
  PROVIDER_COOLDOWN_MS,
  createProviderHealth,
  isProviderFault,
  providersInOrder,
  retryAfterMs,
} from './providerHealth';

function clocked() {
  let now = 1_000_000;
  return { health: createProviderHealth(() => now), tick: (ms: number) => { now += ms; } };
}

describe('providerHealth — a provider that just failed is tried last, never dropped', () => {
  it('cools a provider down after a failure, and an answer ends the cooldown at once', () => {
    const { health, tick } = clocked();
    expect(health.isAvailable('glm-5.3')).toBe(true);
    health.failed('glm-5.3');
    expect(health.isAvailable('glm-5.3')).toBe(false);
    tick(PROVIDER_COOLDOWN_MS);
    expect(health.isAvailable('glm-5.3')).toBe(true);
    health.failed('glm-5.3');
    health.succeeded('glm-5.3');
    expect(health.isAvailable('glm-5.3')).toBe(true);
  });

  it('doubles the cooldown for a provider that keeps failing, up to the ceiling', () => {
    const { health, tick } = clocked();
    health.failed('second-tier');
    tick(PROVIDER_COOLDOWN_MS);
    health.failed('second-tier');
    tick(PROVIDER_COOLDOWN_MS);
    expect(health.isAvailable('second-tier')).toBe(false);
    tick(PROVIDER_COOLDOWN_MS);
    expect(health.isAvailable('second-tier')).toBe(true);
    for (let i = 0; i < 12; i += 1) health.failed('second-tier');
    tick(PROVIDER_COOLDOWN_MAX_MS - 1);
    expect(health.isAvailable('second-tier')).toBe(false);
    tick(1);
    expect(health.isAvailable('second-tier')).toBe(true);
  });

  it('honours a longer Retry-After the provider asked for, within the ceiling', () => {
    const { health, tick } = clocked();
    health.failed('glm-5.3', 60_000);
    tick(PROVIDER_COOLDOWN_MS);
    expect(health.isAvailable('glm-5.3')).toBe(false);
    tick(60_000 - PROVIDER_COOLDOWN_MS);
    expect(health.isAvailable('glm-5.3')).toBe(true);
    health.failed('third-tier', 10 * PROVIDER_COOLDOWN_MAX_MS);
    tick(PROVIDER_COOLDOWN_MAX_MS);
    expect(health.isAvailable('third-tier')).toBe(true);
  });

  it('orders a chain with the available providers first and the cooling ones last — every one is still tried', () => {
    const { health } = clocked();
    const chain = [{ provider: 'glm-5.3' }, { provider: 'glm-4.7' }, { provider: 'second-tier' }, { provider: 'third-tier' }];
    health.failed('glm-5.3');
    health.failed('second-tier');
    expect(providersInOrder(chain, health).map((stage) => stage.provider)).toEqual(['glm-4.7', 'third-tier', 'glm-5.3', 'second-tier']);
    health.failed('glm-4.7');
    health.failed('third-tier');
    expect(providersInOrder(chain, health)).toHaveLength(4);
    health.reset();
    expect(providersInOrder(chain, health)).toEqual(chain);
  });

  it('blames the provider for what is about the provider, never for a refusal of one request', () => {
    expect([401, 403, 404, 408, 425, 429, 500, 502, 503, 504].every(isProviderFault)).toBe(true);
    expect([200, 400, 413, 422].some(isProviderFault)).toBe(false);
  });

  it('reads Retry-After in seconds or as an HTTP date', () => {
    const now = Date.parse('2026-10-24T09:00:00Z');
    expect(retryAfterMs('30', now)).toBe(30_000);
    expect(retryAfterMs('Sat, 24 Oct 2026 09:01:00 GMT', now)).toBe(60_000);
    expect(retryAfterMs(null, now)).toBeNull();
    expect(retryAfterMs('0', now)).toBeNull();
    expect(retryAfterMs('soon', now)).toBeNull();
    expect(retryAfterMs('Sat, 24 Oct 2026 08:59:00 GMT', now)).toBeNull();
  });
});
