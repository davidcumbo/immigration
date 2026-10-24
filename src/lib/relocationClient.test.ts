import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./freshAccessToken', () => ({ freshAccessToken: async () => 'test-token' }));

import { parseProposalPreview, runPanfiloTool } from './relocationClient';

const PREVIEW = {
  kind: 'booking', serviceId: 'svc-1', serviceTitle: 'Consulta de visto', businessName: 'Ana Advogada',
  startsAt: '2027-02-02T10:00:00.000Z', endsAt: '2027-02-02T10:45:00.000Z', timeZone: 'Europe/Lisbon', minutes: 45,
  price: 80, currency: 'EUR', confirmation: 'manual', mode: 'standard', note: 'Visto D1',
};

afterEach(() => vi.unstubAllGlobals());

describe('parseProposalPreview — what a booking card draws', () => {
  it('takes a whole booking, field by field', () => {
    expect(parseProposalPreview(PREVIEW)).toEqual(PREVIEW);
    expect(parseProposalPreview({ ...PREVIEW, businessName: null, price: null, currency: null, note: null })).toMatchObject({ businessName: null, price: null, currency: null, note: null });
  });

  it('refuses anything that is not one — a card never draws half a booking', () => {
    expect(parseProposalPreview(null)).toBeNull();
    expect(parseProposalPreview('booking')).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, kind: 'task' })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, serviceTitle: '' })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, startsAt: 'later' })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, minutes: 0 })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, minutes: '45' })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, confirmation: 'maybe' })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, mode: 'phone' })).toBeNull();
    expect(parseProposalPreview({ ...PREVIEW, timeZone: undefined })).toBeNull();
  });

  it('bounds what a card shows of text a third party wrote', () => {
    const parsed = parseProposalPreview({ ...PREVIEW, businessName: 'x'.repeat(500), note: 'n'.repeat(900), currency: 'EURO-LONG' });
    expect(parsed?.businessName).toHaveLength(200);
    expect(parsed?.note).toHaveLength(500);
    expect(parsed?.currency).toBe('EURO-');
  });
});

describe('runPanfiloTool', () => {
  it('sends the device\'s time zone with the call, so a booking reads — and tells the specialist — the member\'s own clock', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok', name: 'book_service', kind: 'write', result: {} }));
    vi.stubGlobal('fetch', fetchMock);
    await runPanfiloTool({ tool: 'book_service', args: { service_id: 'svc-1' }, confirmToken: 'tok', language: 'pt' }, 'user-1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/ai/tools/run');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ tool: 'book_service', args: { service_id: 'svc-1' }, confirmToken: 'tok', language: 'pt' });
    expect(body.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-token');
    // A tool call never hangs the card that asked for it.
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('says the panel is unavailable when the call never arrives, instead of the engine\'s own words', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(runPanfiloTool({ tool: 'book_service', args: {}, language: 'pt' }, 'user-1'))
      .rejects.toThrow('O painel está temporariamente indisponível. Tenta novamente em instantes.');
  });
});
