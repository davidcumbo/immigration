import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261208120000_event_create_any_user_monetization_guard.sql', import.meta.url),
  'utf8',
);

describe('event create + monetization guard migration', () => {
  it('widens events_insert for ordinary members and guards contributions', () => {
    expect(migration).toMatch(/create policy events_insert/i);
    expect(migration).toMatch(/event_monetization_allowed/);
    expect(migration).toMatch(/enforce_event_monetization/);
    expect(migration).toMatch(/contributions_enabled/);
  });
});
