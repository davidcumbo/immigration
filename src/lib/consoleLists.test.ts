import { describe, expect, it } from 'vitest';
import { parseConsolePerson } from './consoleLists';

describe('parseConsolePerson', () => {
  it('maps an RPC row with status banned', () => {
    const person = parseConsolePerson({
      id: '11111111-1111-1111-1111-111111111111',
      full_name: 'Ada Lovelace',
      email: 'ada@example.com',
      avatar_url: null,
      status: 'banned',
      created_at: '2026-11-11T00:00:00Z',
      deactivated_until: null,
      is_banned: true,
    });
    expect(person.status).toBe('banned');
    expect(person.fullName).toBe('Ada Lovelace');
    expect(person.email).toBe('ada@example.com');
  });

  it('treats is_banned as banned even when status is active', () => {
    const person = parseConsolePerson({
      id: '22222222-2222-2222-2222-222222222222',
      full_name: null,
      email: null,
      avatar_url: null,
      status: 'active',
      created_at: null,
      deactivated_until: null,
      is_banned: true,
    });
    expect(person.status).toBe('banned');
  });
});
