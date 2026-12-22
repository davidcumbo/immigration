import { describe, expect, it, vi } from 'vitest';
import { handleListingReport } from './listingReport';

function deps(overrides: Partial<Parameters<typeof handleListingReport>[1]> = {}) {
  return {
    getBearerToken: () => 'tok',
    getUserId: async () => 'user-1',
    allowRateLimit: async () => true,
    callUserRpc: vi.fn(async () => ({ ok: true, status: 200, data: { ok: true } })),
    json: (data: unknown, status = 200) => Response.json(data, { status }),
    ...overrides,
  };
}

describe('listing report', () => {
  it('sends a paid-not-received report to the listing RPC', async () => {
    const d = deps();
    const response = await handleListingReport(
      new Request('https://example.test/api/trust/listing-report', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'product',
          targetId: '00000000-0000-0000-0000-00000000aa01',
          reason: 'paid_not_received',
        }),
      }),
      d,
    );
    expect(response.status).toBe(200);
    expect(d.callUserRpc).toHaveBeenCalledWith('trust_report_listing', {
      p_target_type: 'product',
      p_target_id: '00000000-0000-0000-0000-00000000aa01',
      p_reason: 'paid_not_received',
    }, 'tok');
  });

  it('refuses an unknown reason', async () => {
    const d = deps();
    const response = await handleListingReport(
      new Request('https://example.test/api/trust/listing-report', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'accommodation',
          targetId: '00000000-0000-0000-0000-00000000aa02',
          reason: 'spam',
        }),
      }),
      d,
    );
    expect(response.status).toBe(422);
    expect(d.callUserRpc).not.toHaveBeenCalled();
  });
});
