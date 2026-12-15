import { describe, expect, it } from 'vitest';
import { normalizeSpecialistSuggestions } from './specialistSuggestions';
import type { RecItem } from './recommendations/types';

const item = (overrides: Partial<RecItem> & { display: RecItem['display'] }): RecItem => ({
  id: 'biz-1',
  score: 1,
  reason: 'discovery',
  ...overrides,
});

describe('normalizeSpecialistSuggestions', () => {
  it('maps owner/business ids and prefers booking proof over category', () => {
    const people = normalizeSpecialistSuggestions([
      item({
        display: {
          name: 'Dav Cumbo',
          ownerId: 'owner-1',
          logoUrl: '/logo.webp',
          category: 'Specialist',
          proofCount: 3,
          proofAvatars: ['/a.webp', 'javascript:alert(1)'],
        },
      }),
    ], 'viewer', (n) => `${n} booked`, 'Especialista');
    expect(people).toEqual([{
      id: 'owner-1',
      businessId: 'biz-1',
      name: 'Dav Cumbo',
      avatarUrl: '/logo.webp',
      reason: 'discovery',
      proofCount: 3,
      proofAvatars: ['/a.webp'],
      proofLabel: '3 booked',
      reasonLabel: undefined,
      categoryLabel: 'Specialist',
    }]);
  });

  it('falls back to category when there is no booking proof', () => {
    const people = normalizeSpecialistSuggestions([
      item({
        display: {
          name: 'Larissa',
          ownerId: 'owner-2',
          category: 'Escolas de Idiomas',
          proofCount: 0,
          proofAvatars: [],
        },
      }),
    ], 'viewer', (n) => `${n} booked`, 'Especialista');
    expect(people[0]?.reasonLabel).toBe('Escolas de Idiomas');
    expect(people[0]?.proofLabel).toBeUndefined();
    expect(people[0]?.proofCount).toBe(0);
  });

  it('skips the viewer and rows without an owner', () => {
    expect(normalizeSpecialistSuggestions([
      item({ display: { name: 'Me', ownerId: 'viewer' } }),
      item({ id: 'biz-2', display: { name: 'No owner' } }),
    ], 'viewer', () => '', 'Especialista')).toEqual([]);
  });
});
