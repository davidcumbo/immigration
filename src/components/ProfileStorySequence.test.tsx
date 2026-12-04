/** @vitest-environment jsdom */
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileStorySequence } from './ProfileStorySequence';

vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));
vi.mock('../lib/platform', () => ({
  mediaSrc: (src: string) => src,
}));
vi.mock('../lib/storyOpen', () => ({
  openStory: vi.fn(),
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ProfileStorySequence', () => {
  it('renders feed-like thumbs with no border outline', () => {
    act(() => {
      root.render(
        <ProfileStorySequence
          stories={[
            {
              id: '11111111-1111-4111-8111-111111111111',
              user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              media_url: 'https://cdn.example/a.jpg',
            },
            {
              id: '22222222-2222-4222-8222-222222222222',
              user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              media_url: 'https://cdn.example/b.jpg',
              media_type: 'video',
            },
          ]}
        />,
      );
    });
    const items = host.querySelectorAll('.profile-story-sequence-item');
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.className).not.toMatch(/\bborder\b/);
      expect((item as HTMLElement).style.border).not.toBe('1px solid');
    }
    expect(host.querySelector('.profile-story-sequence-play')).toBeTruthy();
    expect(host.textContent).toContain('1/2');
  });

  it('renders nothing when there are no stories', () => {
    act(() => {
      root.render(<ProfileStorySequence stories={[]} />);
    });
    expect(host.querySelector('.profile-story-sequence')).toBeNull();
  });
});
