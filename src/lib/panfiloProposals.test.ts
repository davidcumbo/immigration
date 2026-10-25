import { describe, expect, it } from 'vitest';
import { proposalRelation } from './panfiloProposals';

const TASK = '00000000-0000-4000-8000-0000000000aa';

describe('proposalRelation: one card per change, and no change lost', () => {
  it('keeps the card for an exact repeat, or for part of what it already asks — whatever the case of the id', () => {
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK.toUpperCase(), status: 'done' })).toBe('covered');
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done', priority: 'high' }, { id: TASK, status: 'done' })).toBe('covered');
  });

  it('lets a correction or a refinement take the card\'s place: it says at least everything the card said', () => {
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK, status: 'todo' })).toBe('replace');
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK, status: 'done', priority: 'high' })).toBe('replace');
  });

  it('keeps both when each asks for something the other does not', () => {
    // The status card would be lost to a priority card (review, 2026-10-25).
    expect(proposalRelation('create_or_update_task', { id: TASK, status: 'done' }, { id: TASK, priority: 'high' })).toBe('separate');
    expect(proposalRelation('create_or_update_budget_item', { label: 'Voo', planned_amount: 400 }, { label: 'voo', currency: 'EUR' })).toBe('separate');
  });

  it('treats a booking as one time of one service: the same time is covered, another time replaces it', () => {
    const card = { specialist_id: 'S', service_id: 'V', starts_at: '2026-10-27T10:00:00.000Z', mode: 'standard', note: 'Visto' };
    expect(proposalRelation('book_service', card, { specialist_id: 's', service_id: 'v', starts_at: '2026-10-27T10:00:00.000Z' })).toBe('covered');
    expect(proposalRelation('book_service', card, { ...card, starts_at: '2026-10-27T11:00:00.000Z' })).toBe('replace');
    expect(proposalRelation('book_service', card, { ...card, mode: 'video' })).toBe('replace');
  });
});
