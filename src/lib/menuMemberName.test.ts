import { describe, expect, it } from 'vitest';
import { menuMemberName } from './menuMemberName';

describe('menuMemberName', () => {
  it('prefers the username over the full name', () => {
    expect(menuMemberName({ username: 'maria', full_name: 'Maria Silva', email: 'maria@x.com' })).toBe('maria');
  });

  it('falls back to the full name when there is no username', () => {
    expect(menuMemberName({ username: null, full_name: 'Maria Silva', email: 'maria@x.com' })).toBe('Maria Silva');
    expect(menuMemberName({ username: '  ', full_name: 'Maria Silva' })).toBe('Maria Silva');
  });

  it('never returns an email, even when username or full name is the email', () => {
    expect(menuMemberName({ username: 'maria@x.com', full_name: 'Maria Silva', email: 'maria@x.com' })).toBe('Maria Silva');
    expect(menuMemberName({ username: null, full_name: 'maria@x.com', email: 'maria@x.com' })).toBeNull();
    expect(menuMemberName({ username: 'maria@x.com', full_name: null, email: 'other@x.com' })).toBeNull();
    expect(menuMemberName({ username: 'Maria@X.COM', full_name: null, email: 'maria@x.com' })).toBeNull();
  });

  it('returns null when nothing usable is present', () => {
    expect(menuMemberName(null)).toBeNull();
    expect(menuMemberName({})).toBeNull();
    expect(menuMemberName({ username: '', full_name: '  ', email: 'a@b.c' })).toBeNull();
  });
});
