// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const focus = vi.hoisted(() => ({ value: 'people' as 'people' | 'communities' | 'topics' }));
const peopleState = vi.hoisted(() => ({ people: [{ id: 'p1', name: 'Jeremias Jr', avatarUrl: null }] as Array<{ id: string; name: string; avatarUrl: string | null }> }));

vi.mock('../hooks/useSuggestionRailFocus', () => ({
  useSuggestionRailFocus: () => focus.value,
}));
vi.mock('../hooks/usePeopleSuggestionFrequency', () => ({
  usePeopleSuggestionFrequency: () => ({ enabled: true }),
}));
vi.mock('../hooks/useCommunitySuggestionFrequency', () => ({
  useCommunitySuggestionFrequency: () => ({ enabled: true }),
}));
vi.mock('../hooks/useTopicSuggestionFrequency', () => ({
  useTopicSuggestionFrequency: () => ({ enabled: true }),
}));
vi.mock('../hooks/usePeopleSuggestions', () => ({
  usePeopleSuggestions: () => ({ people: peopleState.people, dismiss: vi.fn(), dismissingId: null }),
}));
vi.mock('../hooks/useCommunitySuggestions', () => ({
  useCommunitySuggestions: () => ({ communities: [{ id: 'c1', title: 'Congolais aux USA', avatarUrl: null, memberCount: 0, slug: 'c1' }], join: vi.fn(), dismiss: vi.fn(), busy: false, dismissingId: null, joiningId: null }),
}));
vi.mock('../hooks/useGroupTopicFeed', () => ({
  useGroupTopicFeed: () => ({ topics: [{ id: 't1', name: 'Primeiro emprego', color: '#1d9bf0', group_id: 'g1', group_name: 'Lisboa', group_banner_url: null, group_flag: '', expires_at: '2099-01-01T00:00:00Z', created_at: null, is_member: false, message_count: 0, recent_message_count: 0, viral: false, participant_avatars: [], participant_count: 0 }] }),
}));
vi.mock('./PeopleSuggestions', () => ({ PeopleSuggestions: ({ people }: any) => <div data-rail="people">{people[0].name}</div> }));
vi.mock('./CommunitySuggestions', () => ({ CommunitySuggestions: ({ communities }: any) => <div data-rail="communities">{communities[0].title}</div> }));
vi.mock('./GroupTopicFeedCard', () => ({ GroupTopicFeedCard: ({ topic }: any) => <div data-rail="topics">{topic.name}</div> }));

import { SearchDiscoveryRails } from './SearchDiscoveryRails';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  focus.value = 'people';
  peopleState.people = [{ id: 'p1', name: 'Jeremias Jr', avatarUrl: null }];
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('SearchDiscoveryRails', () => {
  it('shows only the focused rail when multiple rails have content', () => {
    focus.value = 'people';
    act(() => root.render(<SearchDiscoveryRails viewerId="u1" />));
    expect(host.querySelector('[data-rail="people"]')).not.toBeNull();
    expect(host.querySelector('[data-rail="communities"]')).toBeNull();
    expect(host.querySelector('[data-rail="topics"]')).toBeNull();
  });

  it('falls back to the next non-empty rail when the focused kind is empty', () => {
    peopleState.people = [];
    focus.value = 'people';
    act(() => root.render(<SearchDiscoveryRails viewerId="u1" />));
    expect(host.querySelector('[data-rail="people"]')).toBeNull();
    expect(host.querySelector('[data-rail="communities"]')).not.toBeNull();
  });
});
