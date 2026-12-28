import { describe, expect, it } from 'vitest';
import {
  clampPageSize,
  cleanText,
  isUuid,
  isValidBio,
  isValidCommentText,
  isValidEmail,
  isValidMessageText,
  isValidPassword,
  isValidPostText,
} from '../src/lib/validation';

describe('validation', () => {
  it('accepts and rejects emails', () => {
    expect(isValidEmail('davi@immitrip.com')).toBe(true);
    expect(isValidEmail('davi@')).toBe(false);
    expect(isValidEmail('not an email')).toBe(false);
  });

  it('requires a password of at least 8 characters', () => {
    expect(isValidPassword('12345678')).toBe(true);
    expect(isValidPassword('short')).toBe(false);
  });

  it('enforces post/comment/message length limits', () => {
    expect(isValidPostText('Olá')).toBe(true);
    expect(isValidPostText('')).toBe(false);
    expect(isValidPostText('x'.repeat(2001))).toBe(false);
    expect(isValidCommentText('x'.repeat(501))).toBe(false);
    expect(isValidMessageText('x'.repeat(4001))).toBe(false);
  });

  it('strips control characters from text', () => {
    expect(cleanText('Olá\u0000 mundo')).toBe('Olá mundo');
  });

  it('enforces the 150-char bio limit', () => {
    expect(isValidBio('Olá')).toBe(true);
    expect(isValidBio('x'.repeat(151))).toBe(false);
  });

  it('validates uuids', () => {
    expect(isUuid('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });

  it('clamps page sizes to 1..50', () => {
    expect(clampPageSize(10)).toBe(10);
    expect(clampPageSize(0)).toBe(1);
    expect(clampPageSize(999)).toBe(50);
    expect(clampPageSize(Number.NaN)).toBe(10);
  });
});
