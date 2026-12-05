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
vi.mock('../lib/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/platform')>();
  return { ...actual, mediaSrc: (src: string) => src };
});
vi.mock('../lib/profileStoriesClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/profileStoriesClient')>();
  return {
    ...actual,
    fetchProfileStories: vi.fn(async () => []),
  };
});

const lightboxProps: Array<{ stories: Array<{ id: string }>; activeId: string | null }> = [];
vi.mock('./StoryLightbox', () => ({
  StoryLightbox: (props: { stories: Array<{ id: string }>; activeId: string | null }) => {
    lightboxProps.push({ stories: props.stories, activeId: props.activeId });
    return <div data-testid="story-lightbox" data-active={props.activeId ?? ''} data-count={props.stories.length} />;
  },
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  lightboxProps.length = 0;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const STORIES = [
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
] as const;

describe('ProfileStorySequence', () => {
  it('renders compact thumbs with no story-ring contour', () => {
    act(() => {
      root.render(<ProfileStorySequence stories={[...STORIES]} />);
    });
    const items = host.querySelectorAll('.profile-story-sequence-item');
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.className).not.toContain('avatar-story-ring');
      expect(item.getAttribute('data-story-ring')).toBeNull();
    }
    expect(host.querySelector('.profile-story-sequence-play')).toBeTruthy();
    expect(host.textContent).toContain('1/2');
  });

  it('opens the feed StoryLightbox with the whole sequence on a thumb tap', () => {
    act(() => {
      root.render(
        <ProfileStorySequence
          stories={[...STORIES]}
          authorName="Janeth"
          authorAvatar="https://cdn.example/face.jpg"
        />,
      );
    });
    const first = host.querySelector('.profile-story-sequence-item') as HTMLButtonElement;
    act(() => {
      first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const last = lightboxProps[lightboxProps.length - 1];
    expect(last?.activeId).toBe(STORIES[0].id);
    expect(last?.stories.map((row) => row.id)).toEqual(STORIES.map((row) => row.id));
    expect(host.querySelector('[data-testid="story-lightbox"]')?.getAttribute('data-count')).toBe('2');
  });

  it('does not route through openStory (single-id host) — uses the feed lightbox', () => {
    const source = readSource('src/components/ProfileStorySequence.tsx');
    expect(source).toContain('StoryLightbox');
    expect(source).not.toContain('openStory');
    expect(source).toContain('endPrompt');
    expect(source).toContain('onNeedMore');
    expect(source).toContain('sequenceTrackNeedsMore');
  });

  it('asks for the next page when the filmstrip reaches its end', () => {
    const onNeedMore = vi.fn();
    const third = {
      id: '33333333-3333-4333-8333-333333333333',
      user_id: STORIES[0].user_id,
      media_url: 'https://cdn.example/c.jpg',
    };
    act(() => {
      root.render(
        <ProfileStorySequence stories={[...STORIES]} hasMore onNeedMore={onNeedMore} />,
      );
    });
    const track = host.querySelector('.profile-story-sequence-track') as HTMLDivElement;
    // Not at the end yet — clear the mount latch by growing the list without needing more.
    Object.defineProperty(track, 'scrollLeft', { configurable: true, value: 0 });
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 900 });
    act(() => {
      root.render(
        <ProfileStorySequence stories={[...STORIES, third]} hasMore onNeedMore={onNeedMore} />,
      );
    });
    onNeedMore.mockClear();
    Object.defineProperty(track, 'scrollLeft', { configurable: true, value: 600 });
    act(() => {
      track.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    expect(onNeedMore).toHaveBeenCalledTimes(1);
  });

  it('asks for the next page on mount when the first page fits without scrolling', () => {
    const onNeedMore = vi.fn();
    act(() => {
      root.render(
        <ProfileStorySequence stories={[...STORIES]} hasMore onNeedMore={onNeedMore} />,
      );
    });
    const track = host.querySelector('.profile-story-sequence-track') as HTMLDivElement;
    Object.defineProperty(track, 'scrollLeft', { configurable: true, value: 0 });
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 390 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 300 });
    act(() => {
      // Re-render so the length effect re-reads the fitted track.
      root.render(
        <ProfileStorySequence stories={[...STORIES]} hasMore onNeedMore={onNeedMore} />,
      );
    });
    expect(onNeedMore).toHaveBeenCalled();
  });

  it('sits tight under the toolbar, bleeds past cover edges, with no image contour', () => {
    const layout = readSource('src/components/contactProfile.css');
    const css = readSource('src/components/profileStorySequence.css');
    const source = readSource('src/components/ProfileStorySequence.tsx');
    expect(layout).toMatch(/\.contact-profile-identity:has\(\.profile-story-sequence\)[\s\S]*?padding-top:\s*0/);
    expect(layout).toMatch(/\.contact-profile-identity:has\(\.profile-story-sequence\)[\s\S]*?gap:\s*40px/);
    expect(layout).not.toMatch(/\.contact-profile-identity:has\(\.profile-story-sequence\)[\s\S]*?overflow-x:\s*clip/);
    expect(css).toContain('width: min(22vw, 72px)');
    expect(css).toContain('gap: 0.22rem');
    expect(css).toContain('width: calc(100% + (2 * var(--contact-gutter)))');
    expect(css).toContain('overflow: visible');
    expect(css).toContain('padding: 0 var(--contact-gutter)');
    expect(css).not.toContain('26rem');
    expect(css).not.toMatch(/\.profile-story-sequence \{[^}]*overflow:\s*hidden/);
    expect(css).not.toContain('avatar-story-ring');
    expect(source).not.toContain('avatar-story-ring');
  });

  it('shows desktop side arrows on hover so the filmstrip can be slid with the cursor', () => {
    const css = readSource('src/components/profileStorySequence.css');
    const source = readSource('src/components/ProfileStorySequence.tsx');
    expect(source).toContain('profile-story-sequence-arrow--prev');
    expect(source).toContain('profile-story-sequence-arrow--next');
    expect(source).toContain('sequenceScrollStep');
    expect(css).toContain('@media (hover: hover) and (pointer: fine)');
    expect(css).toContain('.profile-story-sequence:hover .profile-story-sequence-arrow:not(:disabled)');
  });

  it('renders nothing when there are no stories', () => {
    act(() => {
      root.render(<ProfileStorySequence stories={[]} />);
    });
    expect(host.querySelector('.profile-story-sequence')).toBeNull();
    expect(host.querySelector('[data-testid="story-lightbox"]')).toBeNull();
  });
});
