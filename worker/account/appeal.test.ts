import { describe, expect, it, vi } from 'vitest';
import { handleAccountAppeal } from './appeal';

function deps(overrides: Partial<Parameters<typeof handleAccountAppeal>[1]> = {}) {
  return {
    getBearerToken: () => 'tok',
    getUserId: async () => 'user-1',
    allowRateLimit: async () => true,
    callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { status: 'pending' } })),
    json: (data: unknown, status = 200) => Response.json(data, { status }),
    ...overrides,
  };
}

describe('account appeal', () => {
  it('sends the reason to trust_submit_appeal', async () => {
    const d = deps();
    const response = await handleAccountAppeal(
      new Request('https://example.test/api/account/appeal', {
        method: 'POST',
        body: JSON.stringify({ reason: 'O comentário foi mal lido.' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_submit_appeal', { p_reason: 'O comentário foi mal lido.' }, 'tok');
  });

  it('refuses a second appeal', async () => {
    const d = deps({
      callUserRpc: vi.fn(async () => ({ ok: false, status: 409, data: { hint: 'appeal_used' } })),
    });
    const response = await handleAccountAppeal(
      new Request('https://example.test/api/account/appeal', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Quero outra revisão.' }),
      }),
      d,
    );
    expect(response.status).toBe(409);
  });
});
