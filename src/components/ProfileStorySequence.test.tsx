/** @vitest-environment jsdom */
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileStorySequence } from './ProfileStorySequence';
import { readSource } from '../test/readSource';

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
  it('renders compact thumbs with the live-story conic ring', () => {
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
      expect(item.className).toContain('avatar-story-ring');
      expect(item.className).toContain('avatar-story-ring--unseen');
      expect(item.getAttribute('data-story-ring')).toBe('unseen');
      expect(item.querySelector('.profile-story-sequence-face')).toBeTruthy();
    }
    expect(host.querySelector('.profile-story-sequence-play')).toBeTruthy();
    expect(host.textContent).toContain('1/2');
  });

  it('sits tight under the toolbar and keeps tiles under the previous size', () => {
    const layout = readSource('src/components/contactProfile.css');
    const css = readSource('src/components/profileStorySequence.css');
    const source = readSource('src/components/ProfileStorySequence.tsx');
    expect(layout).toMatch(/\.contact-profile-identity:has\(\.profile-story-sequence\)[\s\S]*?padding-top:\s*6px/);
    expect(css).toContain('width: min(30vw, 104px)');
    expect(source).toContain('avatar-story-ring--unseen');
  });

  it('renders nothing when there are no stories', () => {
    act(() => {
      root.render(<ProfileStorySequence stories={[]} />);
    });
    expect(host.querySelector('.profile-story-sequence')).toBeNull();
  });
});
