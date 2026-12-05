/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import {
  markSuggestionRailShown,
  readSuggestionRailFocus,
  resetSuggestionRailFocusForTests,
  suggestionRailFocusForVisit,
} from './suggestionRailFocus';

afterEach(() => {
  resetSuggestionRailFocusForTests();
  sessionStorage.clear();
});

describe('suggestionRailFocus', () => {
  it('defaults to people and locks that choice for the visit', () => {
    expect(suggestionRailFocusForVisit('alice')).toBe('people');
    markSuggestionRailShown('alice', 'people');
    expect(readSuggestionRailFocus('alice')).toBe('communities');
    // Same visit still returns the locked people focus.
    expect(suggestionRailFocusForVisit('alice')).toBe('people');
  });

  it('cycles people → communities → topics → places → explorers → people across visits', () => {
    markSuggestionRailShown('alice', 'people');
    resetSuggestionRailFocusForTests();
    expect(suggestionRailFocusForVisit('alice')).toBe('communities');
    markSuggestionRailShown('alice', 'communities');
    resetSuggestionRailFocusForTests();
    expect(suggestionRailFocusForVisit('alice')).toBe('topics');
    markSuggestionRailShown('alice', 'topics');
    resetSuggestionRailFocusForTests();
    expect(suggestionRailFocusForVisit('alice')).toBe('places');
    markSuggestionRailShown('alice', 'places');
    resetSuggestionRailFocusForTests();
    expect(suggestionRailFocusForVisit('alice')).toBe('explorers');
    markSuggestionRailShown('alice', 'explorers');
    resetSuggestionRailFocusForTests();
    expect(suggestionRailFocusForVisit('alice')).toBe('people');
  });
});
