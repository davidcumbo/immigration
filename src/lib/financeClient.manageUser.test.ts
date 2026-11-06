import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc: mocks.rpc } }));

import { HeldAccountError, manageUser } from './financeClient';

const HELD_MESSAGE = 'Este especialista tem serviços confirmados por realizar; o último termina em 2026-11-20 15:00 UTC. Só pode ser desativado ou eliminado depois disso (banir continua possível numa emergência).';

beforeEach(() => mocks.rpc.mockReset());

describe('manageUser', () => {
  it('asks worker_manage_user for the action and returns its answer', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, user_id: 'u1', action: 'ban' }, error: null });
    expect(await manageUser('u1', 'ban', 'abuse', 3)).toEqual({ ok: true, user_id: 'u1', action: 'ban' });
    expect(mocks.rpc).toHaveBeenCalledWith('worker_manage_user', { p_user_id: 'u1', p_action: 'ban', p_reason: 'abuse', p_months: 3 });
  });

  it('carries the database\'s own words when a specialist has confirmed services to perform', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: HELD_MESSAGE, hint: 'confirmed_services', code: '409', details: '{"count":2}' } });
    const failure = await manageUser('u1', 'deactivate', 'x', 1).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(HeldAccountError);
    expect((failure as Error).message).toBe(HELD_MESSAGE);
  });

  it('keeps every other failure a plain error, so the console says "failed"', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Not authorized', hint: '', code: '42501' } });
    const failure = await manageUser('u1', 'delete').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(HeldAccountError);
    expect((failure as Error).message).toBe('Not authorized');
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'No', hint: 'account_blocked', code: '403' } });
    expect(await manageUser('u1', 'delete').catch((error: unknown) => error)).not.toBeInstanceOf(HeldAccountError);
  });
});
