import { describe, expect, it } from 'vitest';
import { adDetailPath, adDetailState, unitFromAdDetailState } from './adDetailNav';
import { testUnit } from './testFixtures';

describe('adDetailNav', () => {
  it('builds the publicidade path with placement', () => {
    expect(adDetailPath('0b8c3a52-1111-4c4c-9a9a-123456789abc', 'STORIES')).toBe(
      '/publicidade/0b8c3a52-1111-4c4c-9a9a-123456789abc?p=STORIES',
    );
  });

  it('carries the unit so the detail page can draw without a wait skeleton', () => {
    const unit = testUnit();
    const state = adDetailState({ unit, reasons: [{ kind: 'broad' }] });
    expect(unitFromAdDetailState(state, unit.id)).toEqual(unit);
    expect(unitFromAdDetailState(state, '00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(unitFromAdDetailState({ adUnit: { ...unit, destinationUrl: 'javascript:alert(1)' } }, unit.id)).toBeNull();
  });
});
