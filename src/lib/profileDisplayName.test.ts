import { describe, expect, it } from 'vitest';
import { isEmailLikeUsername, profileDisplayName } from './profileDisplayName';

describe('profileDisplayName', () => {
  it('prefers a real username over the full name', () => {
    expect(profileDisplayName({ username: 'dambo', full_name: 'Dambo G' })).toBe('dambo');
  });

  it('falls back to the registration full name when there is no username', () => {
    expect(profileDisplayName({ username: null, full_name: 'You Boy' })).toBe('You Boy');
    expect(profileDisplayName({ username: '', full_name: 'You Boy' })).toBe('You Boy');
  });

  it('treats an email-like username as missing so the full name shows', () => {
    expect(profileDisplayName({
      username: 'load-ramp@himmih.internal',
      full_name: 'You Boy',
    })).toBe('You Boy');
  });

  it('uses the fallback only when both are empty', () => {
    expect(profileDisplayName({ username: null, full_name: null })).toBe('Utilizador');
    expect(profileDisplayName({ username: 'a@b.c', full_name: '  ' }, 'Membro')).toBe('Membro');
  });

  it('recognises email-like usernames', () => {
    expect(isEmailLikeUsername('ana@immitrip.com')).toBe(true);
    expect(isEmailLikeUsername('ana')).toBe(false);
  });
});
