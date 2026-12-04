// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const topics = vi.hoisted(() => ({
  list: [
    {
      id: 't1', name: 'Primeiro emprego', color: '#1d9bf0', group_id: 'g1', group_name: 'Lisboa',
      group_banner_url: null, group_flag: '', expires_at: '2099-01-01T00:00:00Z', created_at: null,
      is_member: false, message_count: 3, viral: false, participant_avatars: [], participant_count: 0,
    },
  ],
}));

vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'pt' }),
}));
vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'u1' } } }),
}));
vi.mock('../hooks/useTopicSuggestionFrequency', () => ({
  useTopicSuggestionFrequency: (_viewer: string | undefined, enabled: boolean) => ({ enabled }),
}));
vi.mock('../hooks/useSuggestionRailFocus', () => ({
  useSuggestionRailFocus: () => 'topics',
}));
vi.mock('../hooks/useGroupTopicFeed', () => ({
  useGroupTopicFeed: () => ({ topics: topics.list, loading: false }),
}));
vi.mock('../lib/groupTopicFeed', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/groupTopicFeed')>();
  return { ...actual, markGroupTopicFeedSeen: vi.fn() };
});
vi.mock('../lib/suggestionRailFocus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/suggestionRailFocus')>();
  return { ...actual, markSuggestionRailShown: vi.fn() };
});
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: vi.fn() }));

import { SearchRelatedThemes } from './SearchRelatedThemes';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('SearchRelatedThemes', () => {
  it('renders related theme chips for the query', () => {
    act(() => root.render(
      <MemoryRouter>
        <SearchRelatedThemes query="emprego" />
      </MemoryRouter>,
    ));
    expect(host.textContent).toContain('searchRelatedThemes');
    expect(host.textContent).toContain('Primeiro emprego');
    expect(host.querySelector('a')?.getAttribute('href')).toContain('/chat-group/g1');
  });
});
