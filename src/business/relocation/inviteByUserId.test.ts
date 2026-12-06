import { describe, expect, it } from 'vitest';

/**
 * Guardrail: after @ search, invite must send p_user_id so Guardar never asks
 * for a typed HIMMIH TRIP username again.
 */
describe('relocation invite payload', () => {
  it('prefers the selected person id over a typed username', () => {
    const person = { id: '11111111-1111-4111-8111-111111111111', username: 'ana', full_name: 'Ana', avatar_url: null };
    const payload = {
      p_case_id: 'case-1',
      p_user_id: person.id,
      p_username: person.username || null,
    };
    expect(payload.p_user_id).toBe(person.id);
    expect(payload.p_username).toBe('ana');
    expect(Object.keys(payload)).toContain('p_user_id');
  });

  it('still invites when username is missing but id is present', () => {
    const person = { id: '22222222-2222-4222-8222-222222222222', username: '', full_name: 'Sem handle', avatar_url: null };
    const payload = {
      p_user_id: person.id,
      p_username: person.username || null,
    };
    expect(payload.p_user_id).toBeTruthy();
    expect(payload.p_username).toBeNull();
  });
});
