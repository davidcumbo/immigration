import { describe, expect, it } from 'vitest';
import { CONFIRMATION_TTL_MS, isConfirmationShape, mintConfirmation, verifyConfirmation } from './confirm';

const SECRET = 'a-worker-secret-that-is-long-enough-0123456789';
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = 1_800_000_000_000;

describe('tool confirmation tokens', () => {
  it('confirms the same member, tool and arguments within ten minutes', async () => {
    const { token, expiresAt } = await mintConfirmation(SECRET, USER, 'create_or_update_task', { title: 'x', priority: 'high' }, NOW);
    expect(expiresAt).toBe(NOW + CONFIRMATION_TTL_MS);
    expect(await verifyConfirmation(SECRET, token, USER, 'create_or_update_task', { priority: 'high', title: 'x' }, NOW + 1_000)).toBe(true);
    expect(await verifyConfirmation(SECRET, token, USER, 'create_or_update_task', { priority: 'high', title: 'x' }, NOW + CONFIRMATION_TTL_MS)).toBe(false);
  });

  it('is worthless for other arguments, another tool, another member or another secret', async () => {
    const { token } = await mintConfirmation(SECRET, USER, 'create_or_update_task', { title: 'x' }, NOW);
    expect(await verifyConfirmation(SECRET, token, USER, 'create_or_update_task', { title: 'y' }, NOW)).toBe(false);
    expect(await verifyConfirmation(SECRET, token, USER, 'create_relocation_plan', { title: 'x' }, NOW)).toBe(false);
    expect(await verifyConfirmation(SECRET, token, OTHER, 'create_or_update_task', { title: 'x' }, NOW)).toBe(false);
    expect(await verifyConfirmation('another-secret-that-is-also-long-enough-00', token, USER, 'create_or_update_task', { title: 'x' }, NOW)).toBe(false);
  });

  it('refuses malformed, forged or far-future tokens', async () => {
    expect(await verifyConfirmation(SECRET, undefined, USER, 't', {}, NOW)).toBe(false);
    expect(await verifyConfirmation(SECRET, 'nope', USER, 't', {}, NOW)).toBe(false);
    expect(await verifyConfirmation(SECRET, `${NOW + 1000}.${'0'.repeat(64)}`, USER, 't', {}, NOW)).toBe(false);
    // An expiry further away than the TTL cannot have been minted here.
    const { token } = await mintConfirmation(SECRET, USER, 't', {}, NOW + 60 * 60_000);
    expect(await verifyConfirmation(SECRET, token, USER, 't', {}, NOW)).toBe(false);
  });

  it('signs the facts the card shows too: a change in them voids the confirmation', async () => {
    const shown = { kind: 'booking', price: 80, currency: 'EUR', title: 'Consulta' };
    const { token } = await mintConfirmation(SECRET, USER, 'book_service', { service_id: 's' }, NOW, shown);
    expect(await verifyConfirmation(SECRET, token, USER, 'book_service', { service_id: 's' }, NOW, { title: 'Consulta', currency: 'EUR', price: 80, kind: 'booking' })).toBe(true);
    expect(await verifyConfirmation(SECRET, token, USER, 'book_service', { service_id: 's' }, NOW, { ...shown, price: 120 })).toBe(false);
    // Facts that were never signed cannot be added afterwards, and signed ones cannot be left out.
    expect(await verifyConfirmation(SECRET, token, USER, 'book_service', { service_id: 's' }, NOW)).toBe(false);
    const plain = await mintConfirmation(SECRET, USER, 'book_service', { service_id: 's' }, NOW);
    expect(await verifyConfirmation(SECRET, plain.token, USER, 'book_service', { service_id: 's' }, NOW, shown)).toBe(false);
  });

  it('tells a token that could be genuine from junk without reading anything', async () => {
    const { token } = await mintConfirmation(SECRET, USER, 't', {}, NOW);
    expect(isConfirmationShape(token, NOW)).toBe(true);
    expect(isConfirmationShape(token, NOW + CONFIRMATION_TTL_MS)).toBe(false);
    expect(isConfirmationShape('nope', NOW)).toBe(false);
    expect(isConfirmationShape(undefined, NOW)).toBe(false);
    expect(isConfirmationShape(`${NOW + CONFIRMATION_TTL_MS * 2}.${'a'.repeat(64)}`, NOW)).toBe(false);
  });
});
