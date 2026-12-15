// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

/**
 * Comment rows keep their identity when the sheet re-renders. CommentItem used to be declared
 * inside CommentSection, so every render made it a new component type and React rebuilt every
 * row: a tap that landed while the card around the sheet re-rendered (the Shorts caption
 * timer, a like) hit a button that no longer existed, and an open reply field was rebuilt —
 * keyboard gone — on every keystroke.
 */
const rows = [
  { id: 'c1', post_id: null, short_id: 's1', author_id: 'u2', parent_id: null, content: 'Primeiro', created_at: '2026-10-15T10:00:00Z', likes_count: 0, author: { full_name: 'Ana', avatar_url: '' } },
  { id: 'c2', post_id: null, short_id: 's1', author_id: 'u3', parent_id: null, content: 'Segundo', created_at: '2026-10-15T10:01:00Z', likes_count: 2, author: { full_name: 'Rui', avatar_url: '' } },
];

vi.mock('../lib/supabase', () => {
  const query = (data: unknown) => {
    const builder: Record<string, unknown> = {};
    for (const step of ['select', 'eq', 'order', 'in', 'range', 'is', 'limit']) builder[step] = () => builder;
    builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve);
    return builder;
  };
  return {
    supabase: {
      from: (table: string) => query(
        table === 'comment_likes' || table === 'comment_dislikes' ? [] : rows,
      ),
    },
  };
});
vi.mock('../lib/socialApi', () => ({
  commentApi: {},
  socialApi: {},
  describeSocialError: () => 'erro',
  describeSocialNotice: () => ({ title: 'Aviso', message: 'erro' }),
}));
vi.mock('../lib/storyCommentsClient', () => ({ fetchStoryComments: vi.fn() }));
vi.mock('../lib/openSafeExternalUrl', () => ({ openSafeExternalUrl: vi.fn() }));
vi.mock('./Avatar', () => ({ Avatar: () => <span data-avatar /> }));
vi.mock('./ui/Skeleton', () => ({ CommentSkeleton: () => <div data-skeleton /> }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ profile: { avatar_url: '/media/avatars/viewer.webp' } }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));

import { MemoryRouter } from 'react-router-dom';
import { CommentSection } from './CommentSection';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const session = { user: { id: 'viewer', user_metadata: {} }, access_token: 't' } as unknown as Session;
let host: HTMLDivElement;
let root: Root;

/** Sheet is portaled to document.body (not the React host). */
const sheetRoot = () => document.body.querySelector<HTMLElement>('[role="dialog"]') ?? document.body;

async function render(onClose: () => void) {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <CommentSection postId="s1" resourceType="short" session={session} glass onClose={onClose} />
      </MemoryRouter>,
    );
  });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}
const buttonsNamed = (text: string) => [...sheetRoot().querySelectorAll('button')].filter((node) => node.textContent === text);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('comment sheet rows', () => {
  it('portals the sheet to document.body so Shorts overflow/snap cannot trap the list', async () => {
    await render(() => {});
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(host.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });

  it('keeps a durable load-more sentinel in the scrollport (pages past the first paint)', async () => {
    await render(() => {});
    const dialog = document.body.querySelector('[role="dialog"]')!;
    const sentinel = dialog.querySelector('[data-comment-sentinel]');
    expect(sentinel).toBeTruthy();
    // Sentinel lives under the overflow-y list, not only when rows already painted.
    const scroller = sentinel!.parentElement!;
    expect(scroller.className).toMatch(/overflow-y-auto/);
  });

  it('keeps every row — and the button under the finger — when the sheet re-renders', async () => {
    await render(() => {});
    const [reply] = buttonsNamed('reply');
    expect(reply).toBeTruthy();
    expect(buttonsNamed('reply')).toHaveLength(2);

    // The owner of the sheet re-renders it with fresh callbacks, as ShortCard does.
    await render(() => {});
    expect(buttonsNamed('reply')[0]).toBe(reply);
    expect(reply.isConnected).toBe(true);
  });

  it('keeps author avatars in the list and omits the compose viewer avatar', async () => {
    await render(() => {});
    const rootEl = sheetRoot();
    const authorLinks = [...rootEl.querySelectorAll('a.comment-author-name')];
    expect(authorLinks.length).toBeGreaterThan(0);
    for (const link of authorLinks) {
      expect(link.parentElement?.querySelector('[data-avatar]')).toBeTruthy();
    }
    // No Avatar next to "Write a comment…" — only row author avatars.
    expect(rootEl.querySelectorAll('[data-avatar]')).toHaveLength(authorLinks.length);
  });

  it('hides the idle mic until an empty send reveals it (group-chat pattern)', async () => {
    await render(() => {});
    const rootEl = sheetRoot();
    const send = rootEl.querySelector<HTMLButtonElement>('button[aria-label="send"]');
    expect(send).toBeTruthy();
    expect(rootEl.querySelector('button[aria-label="recordAudioMessage"]')).toBeNull();
    await act(async () => { send!.click(); });
    expect(sheetRoot().querySelector('button[aria-label="recordAudioMessage"]')).toBeTruthy();
  });

  it('keeps the open reply field (and its focus) while the reader types', async () => {
    await render(() => {});
    act(() => buttonsNamed('reply')[0].click());
    const field = sheetRoot().querySelector<HTMLInputElement>('input[placeholder="writeReply"]')!;
    expect(field).toBeTruthy();
    field.focus();
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setValue.call(field, 'Obrigado');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const after = sheetRoot().querySelector<HTMLInputElement>('input[placeholder="writeReply"]')!;
    expect(after).toBe(field);
    expect(after.value).toBe('Obrigado');
    expect(document.activeElement).toBe(field);
  });
});
