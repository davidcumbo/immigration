import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDiscoveryState } from './journeyContext';

const ENV = { SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'anon' };
const USER = '11111111-1111-4111-8111-111111111111';
const REVIEW = '00000000-0000-4000-9000-000000000001';

afterEach(() => vi.unstubAllGlobals());

describe('what a turn reads of the member\'s documents', () => {
  it('reads the review of each file: a validation card is held back for that file, not for a new one', async () => {
    const queries: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      queries.push(url);
      const body = url.includes('journey_documents')
        ? [
          { id: 'd1', title: 'Passaporte', level: 1, status: 'approved', ai_verified: true, ai_review_id: REVIEW, is_completed: true },
          { id: 'd2', title: 'Extrato', level: 1, status: 'pending', ai_verified: false, ai_review_id: null, is_completed: false },
        ]
        : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    const state = await loadDiscoveryState('jwt', USER, ENV);
    expect(queries.find((query) => query.includes('journey_documents'))).toContain('ai_review_id');
    expect(state!.documents[0]).toMatchObject({ id: 'd1', ai_review_id: REVIEW });
    expect(state!.documents[1]).not.toHaveProperty('ai_review_id');
  });
});
