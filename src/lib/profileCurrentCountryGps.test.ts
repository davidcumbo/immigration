import { describe, expect, it } from 'vitest';
import { shouldAutoMarkVisitFromCurrent } from './profileVisitsClient';

describe('shouldAutoMarkVisitFromCurrent', () => {
  it('marks a visit only when origin and current are different ISO codes', () => {
    expect(shouldAutoMarkVisitFromCurrent('AO', 'PT')).toBe(true);
    expect(shouldAutoMarkVisitFromCurrent('pt', 'PT')).toBe(false);
    expect(shouldAutoMarkVisitFromCurrent('AO', 'AO')).toBe(false);
  });

  it('refuses when either side is missing or not an ISO code', () => {
    expect(shouldAutoMarkVisitFromCurrent('', 'PT')).toBe(false);
    expect(shouldAutoMarkVisitFromCurrent('AO', '')).toBe(false);
    expect(shouldAutoMarkVisitFromCurrent(null, 'PT')).toBe(false);
    expect(shouldAutoMarkVisitFromCurrent('Angola', 'PT')).toBe(false);
  });
});
