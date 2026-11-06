import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./freshAccessToken', () => ({ freshAccessToken: async () => 'test-token' }));

import { PanfiloToolsOffError, isPanfiloToolsOff, parseProposalPreview, runConfirmedTool, runPanfiloTool } from './relocationClient';

const PREVIEW = {
  kind: 'booking', serviceId: 'svc-1', serviceTitle: 'Consulta de visto', businessName: 'Ana Advogada',
  startsAt: '2027-02-02T10:00:00.000Z', endsAt: '2027-02-02T10:45:00.000Z', timeZone: 'Europe/Lisbon', minutes: 45,
  price: 80, currency: 'EUR', confirmation: 'manual', mode: 'standard', note: 'Visto D1',
};

// Modo PANFILO.ai: the three cards of a request for quotes, as the Worker signs them (registry.ts).
const RECIPIENT = { id: 'biz-1', name: 'Ana Advogada', verified: true, reasons: ['exact_kind', 'verified', 'rating'] };
const QUOTE_REQUEST = {
  kind: 'quote_request',
  recipients: [RECIPIENT, { id: 'biz-2', name: 'Bruno Consultor', verified: false, reasons: ['country'] }],
  alternatives: [{ id: 'biz-3', name: 'Carla Jurista', verified: true, reasons: ['language'] }],
  mostQualifiedId: 'biz-1',
  title: 'Visto D7',
  brief: 'Quero pedir o visto D7 para Portugal e preciso de saber que rendimentos contam.',
  caseType: 'legal_review', helpKind: 'lawyer', country: 'PT', language: 'pt', mode: 'any', window: 'two_weeks', sensitive: false, answerHours: 48,
};
const QUOTE_ACCEPT = {
  kind: 'quote_accept', quoteId: 'q-1', requestId: 'r-1', requestRef: 'P-7KQ2AB', title: 'Visto D7', specialist: 'Ana Advogada',
  startsAt: '2027-02-02T10:00:00.000Z', endsAt: '2027-02-02T10:45:00.000Z', timeZone: 'Europe/Lisbon', minutes: 45,
  price: 120, currency: 'EUR', includesTaxes: true, mode: 'video', confirmation: 'auto', validUntil: '2027-01-30T10:00:00.000Z', version: 1,
};
const QUOTE_ADJUST = {
  kind: 'quote_adjust', quoteId: 'q-1', requestRef: 'P-7KQ2AB', specialist: 'Ana Advogada', currency: 'EUR', targetPrice: 80, targetMinutes: null, otherTimes: false,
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
    expect(parsed?.kind).toBe('booking');
    if (parsed?.kind !== 'booking') throw new Error('not a booking');
    expect(parsed.businessName).toHaveLength(200);
    expect(parsed.note).toHaveLength(500);
    expect(parsed.currency).toBe('EURO-');
  });

  it('knows no other kind of card', () => {
    expect(parseProposalPreview({ ...PREVIEW, kind: 'quote' })).toBeNull();
    expect(parseProposalPreview({ kind: 'quote_request' })).toBeNull();
  });
});

describe('parseProposalPreview — the request for quotes Panfilo.ai asks the member to send', () => {
  it('takes the whole card: who receives it, the exact text, the facts, the alternatives', () => {
    expect(parseProposalPreview(QUOTE_REQUEST)).toEqual(QUOTE_REQUEST);
    expect(parseProposalPreview({ ...QUOTE_REQUEST, alternatives: [], sensitive: true })).toMatchObject({ alternatives: [], sensitive: true });
  });

  it('knows who the server ranks first — a recipient or the first alternative, and nobody else', () => {
    expect(parseProposalPreview({ ...QUOTE_REQUEST, mostQualifiedId: 'biz-3' })).toMatchObject({ mostQualifiedId: 'biz-3' });
    for (const mostQualifiedId of ['biz-2', 'biz-9', '', null, undefined]) {
      expect(parseProposalPreview({ ...QUOTE_REQUEST, mostQualifiedId }), String(mostQualifiedId)).toBeNull();
    }
    expect(parseProposalPreview({ ...QUOTE_REQUEST, alternatives: [], mostQualifiedId: 'biz-3' })).toBeNull();
  });

  it('takes a page whose name was only a way to reach it as unnamed — and nothing else for a name', () => {
    const unnamed = { ...QUOTE_REQUEST, recipients: [{ ...RECIPIENT, name: null }] };
    expect(parseProposalPreview(unnamed)).toEqual(unnamed);
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [{ ...RECIPIENT, name: '' }] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [{ ...RECIPIENT, name: 7 }] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [{ ...RECIPIENT, name: undefined }] })).toBeNull();
  });

  it('refuses a card with nobody to send to, more than three, or a recipient the contract does not describe', () => {
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [RECIPIENT, RECIPIENT, RECIPIENT, RECIPIENT] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, alternatives: [RECIPIENT, RECIPIENT, RECIPIENT, RECIPIENT] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [{ ...RECIPIENT, reasons: ['cheapest'] }] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [{ ...RECIPIENT, verified: 'yes' }] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, recipients: [{ id: 'biz-1', name: 'Ana', verified: true }] })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, alternatives: undefined })).toBeNull();
  });

  it('refuses a text or a fact outside the contract: the member confirms exactly what the server will send', () => {
    expect(parseProposalPreview({ ...QUOTE_REQUEST, title: '' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, title: 't'.repeat(81) })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, brief: 'b'.repeat(1201) })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, caseType: 'other' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, helpKind: 'plumber' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, country: 'Portugal' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, mode: 'phone' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, window: 'tomorrow' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, sensitive: 'yes' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_REQUEST, answerHours: 0 })).toBeNull();
  });
});

describe('parseProposalPreview — the quote Panfilo.ai asks the member to accept', () => {
  it('takes the whole quote, free or paid, titled or redacted, from a page with a name or without one', () => {
    expect(parseProposalPreview(QUOTE_ACCEPT)).toEqual(QUOTE_ACCEPT);
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, price: 0, currency: null, title: null })).toMatchObject({ price: 0, currency: null, title: null });
    // The Worker names the specialist as the page names itself, or null (registry.ts QuoteAcceptPreview).
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, specialist: null })).toEqual({ ...QUOTE_ACCEPT, specialist: null });
  });

  it('refuses terms the database would not hold: a price without its currency, a reference that is not one, a version of nothing', () => {
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, price: 0 })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, currency: null })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, price: -5 })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, requestRef: 'P-7KQ2' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, version: 0 })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, minutes: 45.5 })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, validUntil: 'soon' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, includesTaxes: undefined })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, confirmation: 'maybe' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, specialist: '' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ACCEPT, specialist: undefined })).toBeNull();
  });
});

describe('parseProposalPreview — the adjustment Panfilo.ai asks the member to send', () => {
  it('takes a card that asks for at least one thing, of a page with a name or without one', () => {
    expect(parseProposalPreview(QUOTE_ADJUST)).toEqual(QUOTE_ADJUST);
    expect(parseProposalPreview({ ...QUOTE_ADJUST, specialist: null })).toEqual({ ...QUOTE_ADJUST, specialist: null });
    expect(parseProposalPreview({ ...QUOTE_ADJUST, targetPrice: null, targetMinutes: 45 })).toMatchObject({ targetMinutes: 45 });
    expect(parseProposalPreview({ ...QUOTE_ADJUST, targetPrice: null, otherTimes: true })).toMatchObject({ otherTimes: true });
  });

  it('refuses a card that asks for nothing, or for a target that is not one', () => {
    expect(parseProposalPreview({ ...QUOTE_ADJUST, targetPrice: null })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ADJUST, targetPrice: -1 })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ADJUST, targetMinutes: 0, targetPrice: null })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ADJUST, otherTimes: 'yes' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ADJUST, requestRef: 'r-1' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ADJUST, specialist: '' })).toBeNull();
    expect(parseProposalPreview({ ...QUOTE_ADJUST, specialist: undefined })).toBeNull();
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

  it('sends the confirmed card back with its token, so a confirm whose answer was lost reads back as done — and never a card without one', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok', name: 'accept_specialist_quote', kind: 'write', result: {} }));
    vi.stubGlobal('fetch', fetchMock);
    // The card as the page holds it: parsed from what the Worker sent, every field as it came.
    const preview = parseProposalPreview(QUOTE_ACCEPT);
    expect(preview).toEqual(QUOTE_ACCEPT);
    await runPanfiloTool({ tool: 'accept_specialist_quote', args: { quote_id: 'q-1' }, confirmToken: 'tok', preview, language: 'pt' }, 'user-1');
    await runPanfiloTool({ tool: 'accept_specialist_quote', args: { quote_id: 'q-1' }, preview, language: 'pt' }, 'user-1');
    const [first, second] = fetchMock.mock.calls.map((call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)));
    expect(first).toMatchObject({ confirmToken: 'tok', preview: QUOTE_ACCEPT });
    expect(second.preview).toBeUndefined();
    expect(second.confirmToken).toBeUndefined();
  });

  it('says the panel is unavailable when the call never arrives, instead of the engine\'s own words', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(runPanfiloTool({ tool: 'book_service', args: {}, language: 'pt' }, 'user-1'))
      .rejects.toThrow('O painel está temporariamente indisponível. Tenta novamente em instantes.');
  });

  it('hands a proposal over with its target and its preview read whole, and without a preview the contract does not describe', async () => {
    const proposal = { status: 'confirmation_required', name: 'accept_specialist_quote', args: { quote_id: 'q-1', starts_at: QUOTE_ACCEPT.startsAt, request_id: 'r-1' }, token: 'tok', expiresAt: 1_900_000_000_000, summary: 'Aceitar', target: 'accept:r-1' };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...proposal, preview: QUOTE_ACCEPT })));
    expect(await runPanfiloTool({ tool: 'accept_specialist_quote', args: {}, language: 'pt' }, 'user-1')).toEqual({ ...proposal, preview: QUOTE_ACCEPT });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...proposal, preview: { kind: 'quote_accept', quoteId: 'q-1' } })));
    expect(await runPanfiloTool({ tool: 'accept_specialist_quote', args: {}, language: 'pt' }, 'user-1')).toEqual(proposal);
  });

  it('says the tools are off for this account when the route answers so, apart from any other failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Not found.', code: 'assistant_off' }, { status: 404 })));
    const failure = await runPanfiloTool({ tool: 'withdraw_quote_request', args: { request_id: 'r-1' }, language: 'pt' }, 'user-1').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PanfiloToolsOffError);
    expect(isPanfiloToolsOff(failure)).toBe(true);
    expect(isPanfiloToolsOff(new Error('Not found.'))).toBe(false);
    // A 404 that is about a thing (a quote that is gone) keeps the server's words.
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Essa proposta já não existe.' }, { status: 404 })));
    await expect(runPanfiloTool({ tool: 'withdraw_quote_request', args: {}, language: 'pt' }, 'user-1')).rejects.toThrow('Essa proposta já não existe.');
  });
});

describe('runConfirmedTool', () => {
  it('shows the member the proposal with its preview and target, and runs nothing when they say no', async () => {
    const proposal = { status: 'confirmation_required', name: 'ask_quote_adjustment', args: { quote_id: 'q-1', target_price: 80 }, token: 'tok', expiresAt: 1_900_000_000_000, summary: 'Pedir 80 EUR', target: 'adjust:q-1', preview: QUOTE_ADJUST };
    const fetchMock = vi.fn(async () => Response.json(proposal));
    vi.stubGlobal('fetch', fetchMock);
    const confirm = vi.fn(async () => false);
    expect(await runConfirmedTool({ tool: 'ask_quote_adjustment', args: { quote_id: 'q-1', target_price: 80 }, language: 'pt' }, confirm, 'user-1')).toBeNull();
    expect(confirm).toHaveBeenCalledWith({ tool: 'ask_quote_adjustment', summary: 'Pedir 80 EUR', args: proposal.args, token: 'tok', expiresAt: proposal.expiresAt, target: 'adjust:q-1', preview: QUOTE_ADJUST });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
