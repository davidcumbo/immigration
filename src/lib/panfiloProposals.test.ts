import { describe, expect, it } from 'vitest';
import { makesNew, parseStoredProposals, proposalRelation, sameProposal, scrubFakeToolProse, scrubUnmintedCardClaims, serializeStoredProposals } from './panfiloProposals';

const TASK = '00000000-0000-4000-8000-0000000000aa';
const QUOTE = '00000000-0000-4000-8000-0000000000bb';

describe('proposalRelation: one card per change, and no change lost', () => {
  it('keeps the card for an exact repeat, or for part of what it already asks — whatever the case of the id', () => {
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK.toUpperCase(), status: 'done' })).toBe('covered');
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done', priority: 'high' }, { id: TASK, status: 'done' })).toBe('covered');
  });

  it('lets a correction or a refinement take the card\'s place', () => {
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK, status: 'todo' })).toBe('replace');
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK, status: 'done', priority: 'high' })).toBe('replace');
    // A field both set, to another value, corrects the card even when the proposal says less.
    expect(proposalRelation('create_relocation_plan', { destination_country: 'Canadá', visa_type: 'Estudo' }, { destination_country: 'Portugal' })).toBe('replace');
  });

  it('never keeps two cards that would create the same new row twice', () => {
    expect(proposalRelation('create_or_update_budget_item', { label: 'Voo', planned_amount: 400 }, { label: 'voo', currency: 'EUR' })).toBe('replace');
    expect(proposalRelation('create_or_update_task', { title: 'Pedir o passaporte' }, { title: 'pedir o passaporte', priority: 'high' })).toBe('replace');
  });

  it('keeps both when each asks something different of one existing row', () => {
    // The status card would be lost to a priority card (review, 2026-10-25).
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK, priority: 'high' })).toBe('separate');
  });

  it('treats a booking as one time of one service: the same time, mode and note are covered, anything else replaces it', () => {
    const card = { specialist_id: 'S', service_id: 'V', starts_at: '2026-10-27T10:00:00.000Z', mode: 'standard', note: 'Visto' };
    expect(proposalRelation('book_service', card, { specialist_id: 's', service_id: 'v', starts_at: '2026-10-27T10:00:00.000Z' })).toBe('covered');
    expect(proposalRelation('book_service', card, { ...card, starts_at: '2026-10-27T11:00:00.000Z' })).toBe('replace');
    expect(proposalRelation('book_service', card, { ...card, mode: 'video' })).toBe('replace');
    expect(proposalRelation('book_service', card, { ...card, note: 'Visto D1' })).toBe('replace');
  });

  it('tells the very same change from a part of it', () => {
    expect(sameProposal({ id: TASK, status: 'done' }, { id: TASK.toUpperCase(), status: 'done' })).toBe(true);
    expect(sameProposal({ id: TASK, status: 'done', priority: 'high' }, { id: TASK, status: 'done' })).toBe(false);
  });
});

describe('Modo PANFILO.ai: one request card per chat, one acceptance per quote and time', () => {
  const request = { specialist_ids: ['S-A', 'S-B'], title: 'Visto D7', brief: 'Preciso de ajuda com o visto D7 para Portugal.', case_type: 'no_listed_service', kind: 'lawyer', country: 'PT' };

  it('keeps the request card for the same text to the same specialists, in any order and case of the ids', () => {
    expect(proposalRelation('request_specialist_quotes', request, { ...request, specialist_ids: ['s-b', 's-a'] })).toBe('covered');
  });

  it('lets a request to other specialists, or with another text, take the card\'s place: one open request card per chat', () => {
    expect(proposalRelation('request_specialist_quotes', request, { ...request, specialist_ids: ['S-A'] })).toBe('replace');
    expect(proposalRelation('request_specialist_quotes', request, { ...request, brief: 'Preciso de ajuda com o visto D7 e o NIF.' })).toBe('replace');
    expect(proposalRelation('request_specialist_quotes', request, { ...request, title: 'Visto D7 e NIF' })).toBe('replace');
    // Narrower facts with the same text and specialists are still the same request.
    expect(proposalRelation('request_specialist_quotes', request, { specialist_ids: ['S-A', 'S-B'], title: 'Visto D7', brief: request.brief })).toBe('covered');
  });

  it('lets the same text to the same specialists on another term take the card\'s place: a correction is never dropped as a repeat', () => {
    const card = { ...request, mode_wanted: 'any', window: 'flexible', sensitive: false };
    for (const other of [{ case_type: 'document_review' }, { kind: 'consultant' }, { country: 'ES' }, { mode_wanted: 'video' }, { window: 'this_week' }, { sensitive: true },
      { need: 'advogado de imigração' }, { city: 'Porto' }]) {
      expect(proposalRelation('request_specialist_quotes', card, { ...card, ...other }), JSON.stringify(other)).toBe('replace');
    }
    expect(proposalRelation('request_specialist_quotes', card, { ...card })).toBe('covered');
  });

  it('treats accepting a quote as one quote at one time, and another time or another quote as a replacement', () => {
    const accept = { quote_id: QUOTE, starts_at: '2026-11-05T10:00:00.000Z', request_id: 'r-1' };
    expect(proposalRelation('accept_specialist_quote', accept, { quote_id: QUOTE.toUpperCase(), starts_at: '2026-11-05T10:00:00.000Z' })).toBe('covered');
    expect(proposalRelation('accept_specialist_quote', accept, { ...accept, starts_at: '2026-11-06T10:00:00.000Z' })).toBe('replace');
    expect(proposalRelation('accept_specialist_quote', accept, { ...accept, quote_id: TASK })).toBe('replace');
  });

  it('knows which changes make something new on every confirmation, so a held twin is never replayed after one succeeded', () => {
    expect(makesNew('request_specialist_quotes', request)).toBe(true);
    expect(makesNew('accept_specialist_quote', { quote_id: QUOTE, starts_at: '2026-11-05T10:00:00.000Z' })).toBe(true);
    expect(makesNew('book_service', { service_id: 'V' })).toBe(true);
    // An adjustment and a withdrawal act on a row that exists: a repeat is the same change, not a second one.
    expect(makesNew('ask_quote_adjustment', { quote_id: QUOTE, target_price: 80 })).toBe(false);
    expect(makesNew('withdraw_quote_request', { request_id: 'r-1' })).toBe(false);
    expect(makesNew('create_or_update_task', { id: TASK, status: 'done' })).toBe(false);
    expect(makesNew('create_or_update_task', { title: 'Nova' })).toBe(true);
  });
});

describe('parseStoredProposals / serializeStoredProposals', () => {
  it('round-trips the cards the Durable Object stores with an answer', () => {
    const cards = [{
      tool: 'save_campaign_draft',
      summary: 'Save the campaign «Viva» as a draft',
      args: { name: 'Viva', budget_cents: 200 },
      token: '1800000000000.abc',
      expiresAt: 1_800_000_000_000,
      target: 'campaign:new:viva',
    }];
    const json = serializeStoredProposals(cards);
    expect(json).toContain('save_campaign_draft');
    expect(parseStoredProposals(json)).toEqual(cards);
    expect(parseStoredProposals(cards)).toEqual(cards);
    expect(parseStoredProposals('not-json')).toEqual([]);
    expect(serializeStoredProposals([])).toBeNull();
  });
});

describe('scrubFakeToolProse', () => {
  it('removes invented tool lines and thinking tags from Business and Social answers', () => {
    expect(scrubFakeToolProse('Claro.</think>[save_campaign_draft → nome: Viva]\nConfirma.')).toBe('Claro.\nConfirma.');
    expect(scrubFakeToolProse('[book_service -> starts_at: x] ok')).toBe('ok');
  });

  it('drops «Cartão enviado» only when no card was minted', () => {
    expect(scrubUnmintedCardClaims('Cartão reenviado: «Guardar». Confirma no chat.', false)).toBe('Confirma no chat.');
    expect(scrubUnmintedCardClaims('Cartão enviado: «Guardar». Confirma no chat.', true)).toBe('Cartão enviado: «Guardar». Confirma no chat.');
  });
});
