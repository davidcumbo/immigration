import { describe, expect, it } from 'vitest';
import { proposalRelation, sameProposal } from './panfiloProposals';

const TASK = '00000000-0000-4000-8000-0000000000aa';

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
