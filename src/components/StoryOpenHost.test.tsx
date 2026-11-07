// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "Ver" on the publish tray opens the story just published in the story viewer, over the screen
 * the creator is on: no navigation, no page in between. The viewer is the platform's one
 * (StoryLightbox, recorded here), the story is read by id once — at publish time, so the tap
 * finds it held — and leaving the screen closes it.
 */
const STORY_ID = '00000000-0000-4000-8000-000000000001';
const row = {
  id: STORY_ID, user_id: 'me', media_url: 'https://immitrip.com/media/stories/poster.webp', description: 'Lisboa',
  created_at: '2026-11-06T10:00:00Z', expires_at: '2099-01-01T00:00:00Z', reactions_count: 0, views_count: 0,
  full_name: 'Ana', avatar_url: null, media_type: 'video', video_path: 'stories/x.mp4', poster_path: 'p',
  duration_seconds: 12, width: 720, height: 1280, background_id: null,
};

const db = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args: unknown }>,
  answers: [] as Array<unknown>,
}));
vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => {
      db.calls.push({ fn, args });
      const data = db.answers.length > 1 ? db.answers.shift() : db.answers[0];
      return { maybeSingle: () => Promise.resolve({ data: data ?? null, error: null }) };
    },
  },
}));

const viewer = vi.hoisted(() => ({ props: null as null | { stories: Array<{ id: string }>; activeId: string | null; onClose: () => void } }));
vi.mock('./StoryLightbox', () => ({
  StoryLightbox: (props: { stories: Array<{ id: string }>; activeId: string | null; onClose: () => void }) => {
    viewer.props = props;
    return props.activeId ? <div data-testid="story-viewer" data-active={props.activeId} /> : null;
  },
}));

const toast = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/permissionAsk', () => ({ requestNotificationPermission: () => Promise.resolve('denied') }));
// The tray's queue machinery is not what is tested: only the store it reads.
vi.mock('../lib/publishQueue/engine', () => ({
  cancelPublish: vi.fn(), retryPublish: vi.fn(), restorePublishJobs: vi.fn(),
  dismissPublish: (id: string) => removePublishJob(id),
}));
vi.mock('../lib/publishQueue/outbox', () => ({ hasOutboxFlag: () => false }));

import { emitPublished, removePublishJob, resetPublishJobs, upsertPublishJob, type PublishJob } from '../lib/publishQueue/store';
import { PublishSlot } from './publish/PublishSlot';
import { StoryOpenHost } from './StoryOpenHost';
import { closeStory, openStory } from '../lib/storyOpen';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const job: PublishJob = {
  id: 'job-1', kind: 'story', userId: 'me', pageId: null, label: null, status: 'succeeded', progress: 1,
  error: null, errorKey: null, canRetry: false, result: { id: STORY_ID, status: 'published' },
  thumbnailUrl: null, createdAt: 1,
};

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let client: QueryClient;
let goElsewhere: () => void = () => {};

function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  goElsewhere = () => navigate('/profile/someone');
  return <span data-testid="where">{location.pathname + location.search}</span>;
}

async function draw() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/messages?conv=abc']}>
        <Where />
        <PublishSlot userId="me" />
        <StoryOpenHost />
      </MemoryRouter>
    </QueryClientProvider>,
  ));
}

const settle = async (ms = 0) => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
};
const where = () => host.querySelector('[data-testid="where"]')?.textContent;
const shownStory = () => host.ownerDocument.querySelector('[data-testid="story-viewer"]')?.getAttribute('data-active') ?? null;
const lookups = () => db.calls.filter((call) => call.fn === 'get_turismo_post_by_id');

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  db.calls = [];
  db.answers = [row];
  viewer.props = null;
  toast.addToast.mockReset();
  resetPublishJobs();
  closeStory();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('opening a story by id over the current screen', () => {
  it('"Ver" opens the story just published in the story viewer, without navigating', async () => {
    await draw();
    act(() => upsertPublishJob(job));
    // The moment it is published the story is read (and the viewer fetched) ahead of the tap.
    act(() => emitPublished(job));
    await settle(20);
    expect(lookups()).toEqual([{ fn: 'get_turismo_post_by_id', args: { p_post_id: STORY_ID } }]);

    // The tray is its own chunk (PublishSlot loads it lazily): wait for its card.
    const findVer = () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'shortsPublishView');
    for (let i = 0; i < 100 && !findVer(); i += 1) await settle(50);
    const ver = findVer();
    expect(ver).toBeTruthy();
    await act(async () => { ver!.click(); });
    await settle(20);

    expect(shownStory()).toBe(STORY_ID);
    expect(viewer.props?.stories.map((story) => story.id)).toEqual([STORY_ID]);
    // Still on the screen the creator was on: nothing was navigated to.
    expect(where()).toBe('/messages?conv=abc');
    // Served from the prefetch: no second read.
    expect(lookups()).toHaveLength(1);
    // The card it was opened from is gone.
    expect(host.querySelector('[data-testid="short-upload-card"]')).toBeNull();

    // Closing leaves the member exactly where they were.
    await act(async () => viewer.props!.onClose());
    expect(shownStory()).toBeNull();
    expect(where()).toBe('/messages?conv=abc');
  });

  it('waits for a just-published story the lookup does not find yet, without an error', async () => {
    db.answers = [null, row];
    await draw();
    act(() => openStory(STORY_ID, { justPublished: true }));
    await settle(1000);
    expect(shownStory()).toBe(STORY_ID);
    expect(toast.addToast).not.toHaveBeenCalled();
    expect(lookups()).toHaveLength(2);
  });

  it('says a story is no longer there once, and opens nothing', async () => {
    db.answers = [null];
    await draw();
    act(() => openStory(STORY_ID));
    await settle(20);
    expect(shownStory()).toBeNull();
    expect(toast.addToast).toHaveBeenCalledTimes(1);
    expect(toast.addToast).toHaveBeenCalledWith('storyNoLongerAvailable', 'info');
    // Not a story just published: asked once, never again.
    expect(lookups()).toHaveLength(1);
  });

  it('closes when the member leaves the screen (Back, a link)', async () => {
    await draw();
    act(() => openStory(STORY_ID));
    await settle(20);
    expect(shownStory()).toBe(STORY_ID);
    act(() => goElsewhere());
    await settle();
    expect(where()).toBe('/profile/someone');
    expect(shownStory()).toBeNull();
  });
});
