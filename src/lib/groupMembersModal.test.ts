import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The group chat's "manage members" modal, asserted on its source (ChatGroupPage has no
 * component harness). Both defects below were live: every member was listed as an anonymous
 * "Utilizador", and the list read the whole group twice over.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const FETCH = PAGE.slice(PAGE.indexOf('const fetchMembersList = async'), PAGE.indexOf('const handleRemoveMember'));
const selects = [...FETCH.matchAll(/\.select\('([^']*)'\)/g)].map((match) => match[1]);

describe('the group members modal', () => {
  it('reads one page of members, with their names and avatars, in one request', () => {
    expect(selects).toEqual(['id, user_id, role, joined_at, profile:profiles!group_members_user_id_fkey(full_name, avatar_url)']);
    expect(FETCH).toContain('.range(from, from + MEMBERS_PAGE_SIZE - 1)');
    expect(FETCH).not.toContain(".from('profiles')");
  });

  it('never asks for profiles.email, which signed-in accounts may not read (it failed the whole request)', () => {
    for (const select of selects) expect(select).not.toContain('email');
    expect(PAGE).not.toContain('profile.email');
  });

  it('continues after the members listed now, so removing one skips nobody', () => {
    expect(PAGE).toContain('fetchMembersList(groupMembersList.length)');
  });
});
