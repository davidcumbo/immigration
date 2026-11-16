import { describe, expect, it, vi } from 'vitest';
import { runDocumentReview, signReview, sniffReviewMimeType, toBase64, type ReviewDeps } from './documentReview';
import { AI_SERVER_SAFETY_RULES } from './safety';

const USER = '22222222-2222-4222-8222-222222222222';
const DOC = '11111111-1111-4111-8111-111111111111';
const KEY = `private/journey/${USER}/passaporte.jpg`;
const RESERVATION = '77777777-7777-4777-8777-777777777777';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

function setup(overrides: Partial<ReviewDeps> = {}) {
  const records: any[] = [];
  const visionBodies: any[] = [];
  const deps: ReviewDeps = {
    userId: USER,
    loadDocument: vi.fn(async () => ({ id: DOC, title: 'Passaporte', storage_key: KEY })),
    loadContext: vi.fn(async () => ({ userName: 'Ana Silva', profile: { origin_country: 'Angola', destination_country: 'Portugal', visa_type: 'Estudante' }, brain: [] })),
    readFile: vi.fn(async () => JPEG),
    logBrainUsage: vi.fn(async () => {}),
    usage: {
      begin: vi.fn(async () => ({ ok: true as const, reservationId: RESERVATION, heldUnits: 12, source: 'plan' as const, limitHit: null, usage: null })),
      settle: vi.fn(async () => ({ ok: true as const, settledUnits: 4, returnedUnits: 8, alreadySettled: false, usage: { session: { used: 4 } } })),
      release: vi.fn(async () => ({ ok: true as const, returnedUnits: 12, alreadySettled: false, usage: null })),
    },
    modelId: 'google-ai-studio/gemini-3.5-flash',
    callVision: vi.fn(async (body) => {
      visionBodies.push(body);
      return { ok: true, status: 200, text: '{"status":"approved","feedback":"Passaporte válido‮.","suggestions":["Nada a corrigir"]}', usage: { inputTokens: 3000, outputTokens: 400 } };
    }),
    signingKey: 'test-signing-key-0123456789abcdef0123456789',
    record: vi.fn(async (args) => { records.push(args); return { ok: true, status: 200, code: null }; }),
    limitResponse: (limit) => new Response(JSON.stringify({ limit }), { status: 429 }),
    error: (status, message) => new Response(JSON.stringify({ error: message }), { status }),
    json: (data) => new Response(JSON.stringify(data), { status: 200 }),
    complianceMessage: 'locked',
    fallbackUserName: () => 'Utilizador',
    now: () => 1_700_000_000_000,
    ...overrides,
  };
  return { deps, records, visionBodies };
}

describe('signReview', () => {
  it('produces exactly the HMAC Postgres recomputes (value taken from the live database)', async () => {
    const sig = await signReview('test-signing-key-0123456789abcdef0123456789', {
      documentId: DOC,
      userId: USER,
      storageKey: KEY.replace('passaporte', 'x'),
      issuedAtMs: 1_700_000_000_000,
      review: '{"status":"approved","feedback":"Válido — ação concluída ✓","suggestions":["Não há nada a corrigir"]}',
    });
    expect(sig).toBe('2db1a8f739d96939245979d3489b56edcd86a50c8f3cc41d02c5cc87f48434df');
  });
});

describe('toBase64', () => {
  it('encodes block by block exactly as one whole encoding would, at every length around a block edge', () => {
    const block = 0x8000 * 3;
    for (const length of [0, 1, 2, 3, 0x8000 + 1, block - 1, block, block + 1, block * 2 + 2]) {
      const bytes = new Uint8Array(length).map((_, i) => (i * 31 + 7) % 256);
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      expect(toBase64(bytes)).toBe(btoa(binary));
    }
  });
});

describe('sniffReviewMimeType', () => {
  it('reads the type from the bytes and refuses what the model cannot read', () => {
    expect(sniffReviewMimeType(JPEG)).toBe('image/jpeg');
    expect(sniffReviewMimeType(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('application/pdf');
    expect(sniffReviewMimeType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffReviewMimeType(new TextEncoder().encode('<html><script>'))).toBeNull();
  });
});

describe('runDocumentReview', () => {
  it('analyses the stored file, settles from real usage and records a signed verdict', async () => {
    const { deps, records, visionBodies } = setup();
    const response = await runDocumentReview({ documentId: DOC, language: 'pt' }, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'approved', feedback: 'Passaporte válido.', suggestions: ['Nada a corrigir'], aiVerified: true, usage: { session: { used: 4 } },
    });

    // The model got the server rules, the page's prompt and the file read from storage.
    const body = visionBodies[0];
    expect(body.systemInstruction.parts[0].text).toBe(AI_SERVER_SAFETY_RULES);
    expect(body.contents[0].parts[0].text).toContain('Documento Esperado para este campo: "Passaporte"');
    expect(body.contents[0].parts[0].text).toContain('Nome: Ana Silva');
    // Today's date, so validity is judged against now and not the model's training cutoff.
    expect(body.contents[0].parts[0].text).toContain('Data de hoje: 14 de novembro de 2023.');
    expect(body.contents[0].parts[1].inlineData.mimeType).toBe('image/jpeg');
    expect(deps.readFile).toHaveBeenCalledWith(KEY);

    expect(deps.usage.begin).toHaveBeenCalledWith(expect.objectContaining({ feature: 'gemini_vision', modelId: 'google-ai-studio/gemini-3.5-flash', maxOutputTokens: 4096 }));
    expect(deps.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ reservationId: RESERVATION, inputTokens: 3000, outputTokens: 400, tokensEstimated: false, promptVersion: 'document_review@2' }));

    // The recorded verdict is clean text, bound to this file, and its signature checks out.
    const [record] = records;
    const review = JSON.parse(record.review);
    expect(review).toMatchObject({ status: 'approved', feedback: 'Passaporte válido.', file_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(record.storageKey).toBe(KEY);
    expect(record.signature).toBe(await signReview(deps.signingKey, { documentId: DOC, userId: USER, storageKey: KEY, issuedAtMs: 1_700_000_000_000, review: record.review }));
  });

  it('refuses a file key outside the user’s own prefix without reading it', async () => {
    const { deps } = setup({ loadDocument: vi.fn(async () => ({ id: DOC, title: 'X', storage_key: 'private/journey/33333333-3333-4333-8333-333333333333/x.jpg' })) });
    expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(404);
    expect(deps.readFile).not.toHaveBeenCalled();
    expect(deps.usage.begin).not.toHaveBeenCalled();
  });

  it('stops before any money for a missing file, an oversized file or a type the model cannot read', async () => {
    for (const [overrides, status] of [
      [{ loadDocument: vi.fn(async () => ({ id: DOC, title: 'X', storage_key: null })) }, 409],
      [{ readFile: vi.fn(async () => 'too_large' as const) }, 413],
      [{ readFile: vi.fn(async () => new TextEncoder().encode('not a document')) }, 415],
      [{ loadDocument: vi.fn(async () => null) }, 404],
      [{ loadContext: vi.fn(async () => null) }, 503],
    ] as const) {
      const { deps } = setup(overrides as Partial<ReviewDeps>);
      expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(status);
      expect(deps.usage.begin).not.toHaveBeenCalled();
    }
  });

  it('gives the reservation back when the model does not answer', async () => {
    const { deps } = setup({ callVision: vi.fn(async () => ({ ok: false, status: 503, text: '', usage: null })) });
    expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(502);
    expect(deps.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(deps.record).not.toHaveBeenCalled();
  });

  it('records nothing for an answer that is not a valid verdict, and charges nothing for it', async () => {
    const { deps } = setup({ callVision: vi.fn(async () => ({ ok: true, status: 200, text: 'Parece bom!', usage: { inputTokens: 10, outputTokens: 5 } })) });
    expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(502);
    expect(deps.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(deps.usage.settle).not.toHaveBeenCalled();
    expect(deps.record).not.toHaveBeenCalled();
  });

  it('says so when the file was replaced during the analysis, and charges nothing for a verdict it could not keep', async () => {
    const { deps } = setup({ record: vi.fn(async () => ({ ok: false, status: 400, code: '40001' })) });
    expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(409);
    expect(deps.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(deps.usage.settle).not.toHaveBeenCalled();
  });

  it('gives the whole hold back when recording never answers (a timeout), never a full charge for no verdict', async () => {
    const { deps } = setup({ record: vi.fn(async () => { throw new Error('The operation was aborted due to timeout'); }) });
    expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(503);
    expect(deps.usage.release).toHaveBeenCalledWith(RESERVATION, expect.any(String));
    expect(deps.usage.settle).not.toHaveBeenCalled();
  });

  it('records and settles the model that read the file when that is not the one reserved', async () => {
    const { deps, records } = setup({
      callVision: vi.fn(async () => ({ ok: true, status: 200, text: '{"status":"approved","feedback":"Passaporte válido.","suggestions":[]}', usage: { inputTokens: 800, outputTokens: 90 }, modelId: 'claude-haiku-5-5' })),
    });
    expect((await runDocumentReview({ documentId: DOC, language: 'pt' }, deps)).status).toBe(200);
    expect(deps.usage.settle).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'claude-haiku-5-5', inputTokens: 800, outputTokens: 90 }));
    expect(JSON.parse(records[0].review).model_id).toBe('claude-haiku-5-5');
  });

  it('returns the plan limit unchanged and calls no model', async () => {
    const limit = { type: 'advanced', resetsAt: null, planCode: null, planName: null, sessionLimit: 0, weeklyLimit: 0, weeklyAdvancedLimit: 100, cost: 12, balance: 0 } as const;
    const { deps } = setup({
      usage: { begin: vi.fn(async () => ({ ok: false as const, kind: 'limit' as const, status: 429 as const, limit })), settle: vi.fn(), release: vi.fn() } as unknown as ReviewDeps['usage'],
    });
    const response = await runDocumentReview({ documentId: DOC, language: 'pt' }, deps);
    expect(response.status).toBe(429);
    expect(deps.callVision).not.toHaveBeenCalled();
  });
});
