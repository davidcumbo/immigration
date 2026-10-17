import { describe, expect, it } from 'vitest';
import { stripEach, withoutStaffFields } from './sharedPostRow';

/** The staff-only fields of a moderation decision never stay on a post row the Worker shares. */
const CARD = { id: '00000000-0000-4000-8000-000000000001', created_at: '2026-10-16T00:00:00Z', author_id: null, status: 'approved', title: 'Olá' };

describe('withoutStaffFields', () => {
  it('hands an ordinary card back as the very same object', () => {
    expect(withoutStaffFields(CARD)).toBe(CARD);
  });

  for (const field of ['moderation_note', 'moderated_by', 'moderated_at']) {
    it(`removes ${field}, with a value or null, and leaves the row it was given untouched`, () => {
      for (const value of ['x', null]) {
        const row = { ...CARD, [field]: value };
        const shared = withoutStaffFields(row);
        expect(shared).toEqual(CARD);
        expect(row).toHaveProperty(field);
      }
    });
  }
});

describe('stripEach', () => {
  it('hands the very same list back when no row changed, a new one when one did', () => {
    const clean = [CARD, { ...CARD, id: 'b' }];
    expect(stripEach(clean, withoutStaffFields)).toBe(clean);
    const leaky = [CARD, { ...CARD, id: 'b', moderation_note: null }];
    expect(stripEach(leaky, withoutStaffFields)).toEqual([CARD, { ...CARD, id: 'b' }]);
  });
});
