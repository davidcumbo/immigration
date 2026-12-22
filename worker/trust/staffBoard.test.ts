import { describe, expect, it, vi } from 'vitest';
import { handleTrustAppealDecide, handleTrustBoard, handleTrustShadowban, handleTrustStrike, handleTrustUnfreeze } from './staffBoard';

function deps(overrides: Partial<Parameters<typeof handleTrustBoard>[1]> = {}) {
  return {
    getBearerToken: () => 'tok',
    getUserId: async () => 'staff-1',
    allowRateLimit: async () => true,
    callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { queue: [], appeals: [] } })),
    json: (data: unknown, status = 200) => Response.json(data, { status }),
    ...overrides,
  };
}

describe('trust staff board', () => {
  it('reads the staff board as the signed-in worker', async () => {
    const d = deps();
    const response = await handleTrustBoard(new Request('https://example.test/api/trust/staff-board'), d);
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_staff_board', {}, 'tok');
  });

  it('records a strike and forgets the cached standing', async () => {
    const forgetStanding = vi.fn(async () => undefined);
    const d = deps({
      callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { strikes: 1 } })),
      forgetStanding,
    });
    const response = await handleTrustStrike(
      new Request('https://example.test/api/trust/staff-strike', {
        method: 'POST',
        body: JSON.stringify({ userId: '00000000-0000-4000-8000-000000000001', reason: 'golpe' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_apply_strike', {
      p_user_id: '00000000-0000-4000-8000-000000000001',
      p_reason: 'golpe',
    }, 'tok');
    expect(forgetStanding).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001');
  });

  it('shadowbans a post', async () => {
    const d = deps({ callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: true } })) });
    const response = await handleTrustShadowban(
      new Request('https://example.test/api/trust/staff-shadowban', {
        method: 'POST',
        body: JSON.stringify({ contentType: 'post', contentId: '00000000-0000-4000-8000-000000000002', reason: 'golpe' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_shadowban_content', {
      p_content_type: 'post',
      p_content_id: '00000000-0000-4000-8000-000000000002',
      p_reason: 'golpe',
    }, 'tok');
  });

  it('mirrors the limited reach after a shadowban', async () => {
    const mirrorReach = vi.fn(async () => undefined);
    const d = deps({
      callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: true } })),
      mirrorReach,
    });
    const response = await handleTrustShadowban(
      new Request('https://example.test/api/trust/staff-shadowban', {
        method: 'POST',
        body: JSON.stringify({ contentType: 'post', contentId: '00000000-0000-4000-8000-000000000002', reason: 'golpe' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(mirrorReach).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000002', 0.1);
  });

  it('decides an appeal', async () => {
    const forgetStanding = vi.fn(async () => undefined);
    const d = deps({
      callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: true } })),
      forgetStanding,
    });
    const response = await handleTrustAppealDecide(
      new Request('https://example.test/api/trust/staff-appeal', {
        method: 'POST',
        body: JSON.stringify({ userId: '00000000-0000-4000-8000-000000000001', accept: false, note: 'sem prova' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_decide_appeal', {
      p_user_id: '00000000-0000-4000-8000-000000000001',
      p_accept: false,
      p_note: 'sem prova',
    }, 'tok');
    expect(forgetStanding).not.toHaveBeenCalled();
  });

  it('forgets standing when an appeal is accepted', async () => {
    const forgetStanding = vi.fn(async () => undefined);
    const d = deps({
      callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: true } })),
      forgetStanding,
    });
    const response = await handleTrustAppealDecide(
      new Request('https://example.test/api/trust/staff-appeal', {
        method: 'POST',
        body: JSON.stringify({ userId: '00000000-0000-4000-8000-000000000001', accept: true, note: 'revisto' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(forgetStanding).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001');
  });

  it('refuses a shadowban the database did not apply', async () => {
    const mirrorReach = vi.fn(async () => undefined);
    const d = deps({
      callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: false } })),
      mirrorReach,
    });
    const response = await handleTrustShadowban(
      new Request('https://example.test/api/trust/staff-shadowban', {
        method: 'POST',
        body: JSON.stringify({ contentType: 'post', contentId: '00000000-0000-4000-8000-000000000002', reason: 'golpe' }),
      }),
      d,
    );
    expect(response.status).toBe(404);
    expect(mirrorReach).not.toHaveBeenCalled();
  });

  it('reopens a frozen topic', async () => {
    const d = deps({ callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: true } })) });
    const response = await handleTrustUnfreeze(
      new Request('https://example.test/api/trust/staff-unfreeze', {
        method: 'POST',
        body: JSON.stringify({ topicId: '00000000-0000-4000-8000-000000000003' }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_unfreeze_topic', {
      p_topic_id: '00000000-0000-4000-8000-000000000003',
    }, 'tok');
  });
});
