import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./freshAccessToken', () => ({ freshAccessToken: async () => 'test-token' }));

import { fetchLatestAssessment, requestAssessment } from './assessmentClient';

afterEach(() => vi.unstubAllGlobals());

const UNAVAILABLE = 'A avaliação de imigração está temporariamente indisponível.';

describe('the assessment never hangs the page', () => {
  it('gives both the read and the new assessment a clock', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok', assessment: null }));
    vi.stubGlobal('fetch', fetchMock);
    await fetchLatestAssessment('user-1');
    await requestAssessment({ destination: 'PT', language: 'pt' }, 'user-1').catch(() => null);
    for (const call of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect(call[1].signal).toBeInstanceOf(AbortSignal);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says the assessment is unavailable when the request never arrives, instead of the engine\'s words', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Load failed'); }));
    await expect(fetchLatestAssessment('user-1')).rejects.toThrow(UNAVAILABLE);
    await expect(requestAssessment({ destination: 'PT', language: 'pt' }, 'user-1')).rejects.toThrow(UNAVAILABLE);
  });
});
