import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THIRD_PARTY_NOTICES_PATH, fetchThirdPartyNotices, parseNotices } from './thirdPartyNotices';

describe('third-party notices', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads the file from the platform and keeps only what it checks', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      generated: '2026-11-06',
      packages: [
        { name: 'react', version: '19.0.0', license: 'MIT', homepage: 'https://react.dev/' },
        { name: 'odd', version: '1.0.0', license: 'ISC', homepage: 'javascript:alert(1)' },
      ],
    })));
    expect(await fetchThirdPartyNotices()).toEqual([
      { name: 'react', version: '19.0.0', license: 'MIT', homepage: 'https://react.dev/' },
      { name: 'odd', version: '1.0.0', license: 'ISC' },
    ]);
    expect(fetchMock.mock.calls[0][0]).toMatch(new RegExp(`${THIRD_PARTY_NOTICES_PATH.replace('.', '\\.')}$`));
  });

  it('answers null for a missing or malformed file', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    expect(await fetchThirdPartyNotices()).toBeNull();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ packages: [{ name: 'x' }] })));
    expect(await fetchThirdPartyNotices()).toBeNull();
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await fetchThirdPartyNotices()).toBeNull();
    expect(parseNotices({ packages: 'nope' })).toBeNull();
    expect(parseNotices({ packages: [] })).toEqual([]);
  });
});
