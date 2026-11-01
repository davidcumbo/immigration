import { describe, expect, it } from 'vitest';
import { difficultyLabelKey } from './turismo';
import en from '../lib/i18n/locales/en';
import es from '../lib/i18n/locales/es';

describe('the difficulty of a journey step', () => {
  it('names the five levels, from very easy to very hard, through the dictionary', () => {
    expect([1, 2, 3, 4, 5].map((level) => en[difficultyLabelKey(level)])).toEqual(['Very easy', 'Easy', 'Medium', 'Hard', 'Very hard']);
    expect([1, 5].map((level) => es[difficultyLabelKey(level)])).toEqual(['Muy fácil', 'Muy difícil']);
  });

  it('reads a level outside the scale as medium', () => {
    for (const level of [0, 6, -1, NaN]) expect(difficultyLabelKey(level)).toBe('jnyDifficultyMedium');
  });
});
