import { describe, expect, it } from 'vitest';
import {
  SEARCH_DEBOUNCE_MS,
  SEARCH_PAGE_SIZE,
  SUGGEST_DEBOUNCE_MS,
} from './searchClient';

describe('search client MVP knobs', () => {
  it('debounces typing at 300ms', () => {
    expect(SUGGEST_DEBOUNCE_MS).toBe(300);
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
  });

  it('requests at most 10 hits per page', () => {
    expect(SEARCH_PAGE_SIZE).toBe(10);
  });
});
