// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShortFeedItem } from '../../lib/shortsClient';

/**
 * The Shorts buttons "fail on the tap" (owner, 2026-10-15). Each case below is one measured or
 * proven way a tap was lost, pinned on the real card with only its I/O stood in for.
 */
const mocks = vi.hoisted(() => ({
  signedIn: true,
  paths: { config: { paths_enabled: false, contextual_paths_enabled: false }, known: false },
  like: vi.fn(),
  save: vi.fn(),
  repost: vi.fn(),
  toast: vi.fn(),
  prompt: vi.fn(),
  dismissPrompt: vi.fn(),
  /** What the shared accompany hook answers, and how the card asked it. */
  accompany: { isAccompanying: true, busy: false, accompany: vi.fn() },
  accompanyArgs: [] as unknown[],
  engagement: vi.fn(),
}));

vi.mock('../../lib/AuthContext', () => ({
  useAuth: () => (mocks.signedIn
    ? { user: { id: 'viewer' }, session: { user: { id: 'viewer' }, access_token: 't' } }
    : { user: null, session: null }),
}));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.toast }) }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/savePrompt', () => ({ promptSaveToCollection: mocks.prompt, dismissSavePrompt: mocks.dismissPrompt }));
vi.mock('../../hooks/useAccompanyRelationship', () => ({
  useAccompanyRelationship: (...args: unknown[]) => { mocks.accompanyArgs = args; return mocks.accompany; },
}));
vi.mock('../../lib/shortsClient', () => ({
  toggleShortLike: (...args: unknown[]) => mocks.like(...args),
  toggleShortSave: (...args: unknown[]) => mocks.save(...args),
  toggleShortRepost: (...args: unknown[]) => mocks.repost(...args),
  recordShortEngagement: (...args: unknown[]) => mocks.engagement(...args),
  reportShort: vi.fn(async () => undefined),
  setShortNotInterested: vi.fn(async () => undefined),
  shortsErrorMessage: () => 'falhou',
}));
vi.mock('../../hooks/usePaths', () => ({
  usePathsConfigState: () => mocks.paths,
  usePathsConfig: () => mocks.paths.config,
  useShortHub: () => ({ hub: null, isLoading: false, isError: false, retry: vi.fn() }),
}));
vi.mock('../../lib/paths/signals', () => ({ recordPathSignal: vi.fn() }));
vi.mock('../../lib/shortsVideoPool', () => ({ unlockShortVideoSound: vi.fn() }));
vi.mock('../Avatar', () => ({ Avatar: () => <span data-avatar /> }));
vi.mock('../CommentSection', () => ({ CommentSection: () => <div data-comments /> }));
vi.mock('./ShortPlayer', () => ({ ShortPlayer: () => <div data-testid="player">video</div> }));
vi.mock('./ShortPathDrawer', () => ({ ShortPathDrawer: () => null, shortPathPanelWidth: () => 360 }));
// The panel's spring is not under test; the motion value itself stays real.
vi.mock('motion/react', async () => ({ ...(await vi.importActual<object>('motion/react')), animate: vi.fn() }));

import { CAPTION_VISIBLE_MS, ShortCard } from './ShortCard';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SHORT: ShortFeedItem = {
  id: 'short-1', business_page_id: 'page-1', page_name: 'Visto Fácil', page_logo_url: null,
  page_category: null, page_public_id: null, author_user_id: 'author', caption: 'Qual a diferença entre visto de trabalho e residência',
  category: null, language: 'pt', duration_seconds: 20, width: 720, height: 1280, aspect_ratio: 0.5625,
  playback_type: 'mp4', video_path: 'v.mp4', master_manifest_path: null, poster_path: null, thumbnail_path: null,
  likes_count: 12, comments_count: 3, shares_count: 1, saves_count: 4, views_count: 100,
  is_sponsored: false, published_at: '2026-10-15T00:00:00Z',
  viewer_liked: false, viewer_saved: false, viewer_following: true, score: null,
};

interface HarnessProps {
  isActive?: boolean;
  /** false unmounts the card while the feed state (held here) lives on, as a far card does. */
  mounted?: boolean;
  overrides?: Partial<ShortFeedItem>;
}

function Harness({ isActive = true, mounted = true, overrides }: HarnessProps) {
  const [short, setShort] = useState(() => ({ ...SHORT, ...overrides }));
  return (
    <MemoryRouter initialEntries={['/shorts']}>
      {mounted && <ShortCard
        short={short}
        token={undefined}
        isActive={isActive}
        isNear
        muted
        onToggleMuted={() => {}}
        surface="for_you"
        onDismiss={() => {}}
        onCountsChange={(_id, patch) => setShort((current) => ({ ...current, ...patch }))}
      />}
    </MemoryRouter>
  );
}

let host: HTMLDivElement;
let root: Root;
async function render(props: HarnessProps = {}) {
  await act(async () => { root.render(<Harness {...props} />); });
}
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
/** A rail item: the button and its count, in the wrapper production has always had. */
const slot = (label: string) => button(label)!.parentElement!;
const rail = () => host.querySelector<HTMLElement>('[data-short-rail]')!;
const slotLabels = () => {
  const labels: string[] = [];
  for (const node of rail().children) {
    const directButton = [...node.children].find((child) => child.tagName === 'BUTTON') as HTMLButtonElement | undefined;
    if (directButton) { labels.push(directButton.getAttribute('aria-label') ?? 'BUTTON'); continue; }
    if ([...node.children].some((child) => child.tagName === 'A')) { labels.push('DIV'); continue; }
    for (const child of node.children) {
      const nested = [...child.children].find((el) => el.tagName === 'BUTTON') as HTMLButtonElement | undefined;
      labels.push(nested?.getAttribute('aria-label') ?? child.tagName);
    }
  }
  return labels;
};
// Microtasks only (some tests run on fake timers): enough turns for a write, its deadline race
// and the queue's bookkeeping to settle.
const flush = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A touch event the way the card's native listeners read it (touches[0], cancelable). */
function touch(type: 'touchstart' | 'touchmove' | 'touchend', target: Element, x: number, y: number) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
  act(() => { target.dispatchEvent(event); });
  return event;
}

beforeEach(() => {
  mocks.signedIn = true;
  mocks.paths = { config: { paths_enabled: false, contextual_paths_enabled: false }, known: false };
  mocks.like.mockReset().mockResolvedValue(undefined);
  mocks.save.mockReset().mockResolvedValue(undefined);
  mocks.repost.mockReset().mockResolvedValue(undefined);
  mocks.toast.mockReset();
  mocks.prompt.mockReset();
  mocks.dismissPrompt.mockReset();
  mocks.accompany = { isAccompanying: true, busy: false, accompany: vi.fn(async () => undefined) };
  mocks.engagement.mockReset().mockResolvedValue(undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  // The like/save queues live at module level (they outlive a card): let every write settle.
  await flush();
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('Short card rail: every button stays where the thumb is going', () => {
  it('draws the whole rail from the first frame, even before the card is active or the Paths settings answer', async () => {
    await render({ isActive: false });
    const labels = slotLabels();
    // Avatar block, sound, like, save, repost, share, the compass's held slot, more.
    expect(labels).toEqual(['DIV', 'Ativar som', 'Gostar', 'Guardar', 'repost', 'Partilhar', 'pathsOpenPanel', 'Mais opções']);
    const compass = button('pathsOpenPanel')!;
    expect(compass.disabled).toBe(true);
    expect(slot('pathsOpenPanel').getAttribute('aria-hidden')).toBe('true');
    expect(slot('pathsOpenPanel').className).toContain('invisible');

    // The settings answer "on": the same slot simply becomes the live button, nothing moves.
    mocks.paths = { config: { paths_enabled: true, contextual_paths_enabled: true }, known: true };
    await render({ isActive: true });
    expect(slotLabels()).toEqual(labels);
    expect(button('pathsOpenPanel')!.disabled).toBe(false);
    expect(slot('pathsOpenPanel').className).not.toContain('invisible');
  });

  it('keeps the slot on the card being watched when the answer turns to "no Path"; a card off screen drops it', async () => {
    mocks.paths = { config: { paths_enabled: true, contextual_paths_enabled: true }, known: true };
    await render();
    const labels = slotLabels();
    expect(button('pathsOpenPanel')!.disabled).toBe(false);
    mocks.paths = { config: { paths_enabled: false, contextual_paths_enabled: false }, known: true };
    await render();
    // Under the thumb: same rail, the compass only hidden.
    expect(slotLabels()).toEqual(labels);
    expect(button('pathsOpenPanel')!.disabled).toBe(true);
    expect(slot('pathsOpenPanel').className).toContain('invisible');
    // Once the reader has left it, it takes the rail every other card has.
    await render({ isActive: false });
    expect(button('pathsOpenPanel')).toBeNull();
    await render({ isActive: true });
    expect(button('pathsOpenPanel')).toBeNull();
  });

  it('holds the slot, invisible, while the Paths settings are unknown or their read failed', async () => {
    // A failed read is not an answer (usePathsConfigState reports known=false for it).
    mocks.paths = { config: { paths_enabled: false, contextual_paths_enabled: false }, known: false };
    await render({ isActive: false });
    expect(button('pathsOpenPanel')!.disabled).toBe(true);
    expect(slot('pathsOpenPanel').className).toContain('invisible');
  });

  it('does not take a sideways scroll inside the open comment sheet as a pull for the Path panel', async () => {
    mocks.paths = { config: { paths_enabled: true, contextual_paths_enabled: true }, known: true };
    await render();
    act(() => button('Comentários (3)')!.click());
    const sheet = host.querySelector('[data-comments]')!;
    touch('touchstart', sheet, 300, 600);
    expect(touch('touchmove', sheet, 240, 601).defaultPrevented).toBe(false);
    touch('touchend', sheet, 240, 601);
  });

  it('gives the compass slot up once the settings say there is no Path, and never holds it signed out', async () => {
    mocks.paths = { config: { paths_enabled: false, contextual_paths_enabled: false }, known: true };
    await render();
    expect(button('pathsOpenPanel')).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    mocks.signedIn = false;
    mocks.paths = { config: { paths_enabled: false, contextual_paths_enabled: false }, known: false };
    await render();
    expect(button('pathsOpenPanel')).toBeNull();
  });

  it('reaches the button\'s target down over its count, without touching the markup production has', async () => {
    // jsdom does no hit testing, so the geometry is pinned on the classes: the count is still the
    // button's next sibling (same layout as production), and the button's empty ::after covers it.
    await render();
    const like = button('Gostar')!;
    expect(like.nextElementSibling?.textContent).toBe('12');
    expect(like.className).toContain('h-11');
    expect(like.className).toContain('after:absolute');
    expect(like.className).toContain('after:-bottom-[22px]');
    // A button without a count gets no extension.
    expect(button('Mais opções')!.className).not.toContain('after:absolute');
    act(() => like.click());
    await flush();
    expect(mocks.like).toHaveBeenCalledWith('short-1', true);
  });
});

describe('Short card like and save: optimistic, in order', () => {
  it('shows the like at once and keeps it shown while the write is out — no spinner in its place', async () => {
    const write = deferred();
    mocks.like.mockReturnValueOnce(write.promise);
    await render();
    act(() => button('Gostar')!.click());
    const liked = button('Remover gosto')!;
    expect(liked.getAttribute('aria-pressed')).toBe('true');
    expect(liked.querySelector('.animate-spin')).toBeNull();
    expect(liked.querySelector('svg.lucide-heart')).not.toBeNull();
    expect(liked.parentElement!.textContent).toContain('13');
    await act(async () => { write.resolve(); await write.promise; });
    expect(button('Remover gosto')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('likes on a double tap of the video, and a second double tap never takes the like away', async () => {
    await render();
    const card = host.querySelector('section')!;
    const tapTwice = () => act(() => {
      card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 150, clientY: 300 }));
      card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 155, clientY: 304 }));
    });
    tapTwice();
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true]]);
    expect(button('Remover gosto')).not.toBeNull();
    expect(host.querySelector('.approved-stamp')).not.toBeNull();
    tapTwice();
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true]]);
    expect(button('Remover gosto')).not.toBeNull();
    // A double tap on a rail button is that button's, not a like.
    act(() => { button('Guardar')!.click(); button('Guardar')!.click(); });
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true]]);
  });

  it('sends a quick like → unlike to the server in tap order, so it can never land the other way round', async () => {
    const first = deferred();
    mocks.like.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
    await render();
    act(() => button('Gostar')!.click());
    act(() => button('Remover gosto')!.click());
    expect(button('Gostar')!.getAttribute('aria-pressed')).toBe('false');
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true]]);
    await act(async () => { first.resolve(); await first.promise; });
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true], ['short-1', false]]);
    expect(slot('Gostar').textContent).toContain('12');
  });

  it('puts the like back when its write fails, and says so', async () => {
    mocks.like.mockRejectedValueOnce(new Error('offline'));
    await render();
    act(() => button('Gostar')!.click());
    await flush();
    expect(button('Gostar')!.getAttribute('aria-pressed')).toBe('false');
    expect(slot('Gostar').textContent).toContain('12');
    expect(mocks.toast).toHaveBeenCalledWith('falhou', 'error');
  });

  it('undoes nothing when every write failed but the server already holds the reader\'s last choice', async () => {
    // Like then unlike, both writes rejected: the server never changed, and "not liked" is what
    // the reader ended on — the screen must not jump back to the liked state of the first tap.
    const first = deferred();
    mocks.like.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('offline'));
    await render();
    act(() => button('Gostar')!.click());
    act(() => button('Remover gosto')!.click());
    await act(async () => { first.reject(new Error('offline')); await first.promise.catch(() => undefined); });
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true], ['short-1', false]]);
    expect(button('Gostar')!.getAttribute('aria-pressed')).toBe('false');
    expect(slot('Gostar').textContent).toContain('12');
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('puts back the state the server confirmed when the last write fails', async () => {
    // The like reached the server; the unlike did not: the heart comes back, with its count.
    mocks.like.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
    await render();
    act(() => button('Gostar')!.click());
    await flush();
    act(() => button('Remover gosto')!.click());
    await flush();
    expect(button('Remover gosto')!.getAttribute('aria-pressed')).toBe('true');
    expect(slot('Remover gosto').textContent).toContain('13');
    expect(mocks.toast).toHaveBeenCalledWith('falhou', 'error');
  });

  it('keeps tap order when the card unmounts and mounts again in between (a far card while scrolling)', async () => {
    const first = deferred();
    mocks.like.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
    await render();
    act(() => button('Gostar')!.click());
    await render({ mounted: false });
    await render({ mounted: true });
    act(() => button('Remover gosto')!.click());
    await flush();
    // The unlike waits for the like the unmounted card sent.
    expect(mocks.like.mock.calls).toEqual([['short-1', true]]);
    await act(async () => { first.resolve(); await first.promise; });
    await flush();
    expect(mocks.like.mock.calls).toEqual([['short-1', true], ['short-1', false]]);
  });

  it('saves at once and offers the collection only for the save the reader ended on', async () => {
    const first = deferred();
    mocks.save.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
    await render();
    act(() => button('Guardar')!.click());
    expect(button('Remover dos guardados')!.querySelector('.animate-spin')).toBeNull();
    act(() => button('Remover dos guardados')!.click());
    await act(async () => { first.resolve(); await first.promise; });
    await flush();
    expect(mocks.save.mock.calls).toEqual([['short-1', true], ['short-1', false]]);
    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(mocks.dismissPrompt).toHaveBeenCalledWith({ type: 'short', targetId: 'short-1' });
  });

  // Reposts for Shorts (the owner, 2026-10-24): the same optimistic toggle, its count moving at once.
  it('reposts at once with its count, and a quick repost → undo reaches the server in tap order', async () => {
    const first = deferred();
    mocks.repost.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
    await render();
    act(() => button('repost')!.click());
    const reposted = button('Remover repost')!;
    expect(reposted.getAttribute('aria-pressed')).toBe('true');
    expect(reposted.parentElement!.textContent).toContain('1');
    act(() => reposted.click());
    expect(button('repost')!.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { first.resolve(); await first.promise; });
    await flush();
    expect(mocks.repost.mock.calls).toEqual([['short-1', true], ['short-1', false]]);
  });

  it('puts the repost back, and says so, when the server refuses it', async () => {
    mocks.repost.mockRejectedValueOnce(new Error('nope'));
    await render();
    act(() => button('repost')!.click());
    await flush();
    expect(button('repost')!.getAttribute('aria-pressed')).toBe('false');
    expect(mocks.toast).toHaveBeenCalledWith('falhou', 'error');
  });
});

describe('Short card author: the person, followed through the one accompany relation', () => {
  it('links the avatar, the name and the menu entry to the author\'s profile, never to a page address', async () => {
    await render();
    const links = [...host.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(links.filter((href) => href === '/profile/author').length).toBeGreaterThanOrEqual(2);
    expect(links.some((href) => href?.startsWith('/specialists/'))).toBe(false);
  });

  it('asks the shared hook about the author, seeded with the row\'s own answer, and offers no badge while accompanying', async () => {
    await render();
    expect(mocks.accompanyArgs).toEqual(['author', 'for_you', { includeCounts: false, seed: { following: true }, displayName: 'Visto Fácil' }]);
    expect(button('accompany')).toBeNull();
  });

  it('the badge accompanies the author through the hook and reports the follow as engagement', async () => {
    mocks.accompany = { isAccompanying: false, busy: false, accompany: vi.fn(async () => undefined) };
    await render({ overrides: { viewer_following: false } });
    expect(mocks.accompanyArgs[2]).toEqual({ includeCounts: false, seed: { following: false }, displayName: 'Visto Fácil' });
    act(() => button('accompany')!.click());
    await flush();
    expect(mocks.accompany.accompany).toHaveBeenCalledTimes(1);
    expect(mocks.engagement).toHaveBeenCalledWith('short-1', [{ type: 'followed' }], 'for_you');
  });

  it('never offers the reader their own short to accompany', async () => {
    mocks.accompany = { isAccompanying: false, busy: false, accompany: vi.fn(async () => undefined) };
    await render({ overrides: { author_user_id: 'viewer', viewer_following: false } });
    expect(button('accompany')).toBeNull();
  });
});

describe('Short card caption: never changes under a finger', () => {
  const caption = () => [...host.querySelectorAll('a[href="/profile/author"] span')]
    .find((node) => node.textContent === 'Visto Fácil')!
    .closest('div.absolute')!;

  it('draws the Business page name in regular weight and the description in regular weight', async () => {
    await render({ overrides: { caption: 'Como tirar o visto' } });
    const name = [...host.querySelectorAll('a[href="/profile/author"] span')].find((node) => node.textContent === 'Visto Fácil')!;
    // Organic Shorts: Business page name is smaller and not bold (owner, 2026-11-15).
    expect(name.className).toContain('font-normal');
    expect(name.className).not.toMatch(/font-(semibold|bold|black)/);
    const description = [...host.querySelectorAll('p')].find((node) => node.textContent === 'Como tirar o visto')!;
    expect(description.className).toContain('font-normal');
    expect(description.className).not.toMatch(/font-(semibold|bold|black)/);
  });

  it('comes back on the click, not on the finger going down, and appears without a fade', async () => {
    vi.useFakeTimers();
    await render();
    // It stays a few seconds before it clears (the owner, 2026-10-24: 'deve demorar um pouco').
    act(() => { vi.advanceTimersByTime(CAPTION_VISIBLE_MS - 100); });
    expect(caption().className).toContain('opacity-100');
    act(() => { vi.advanceTimersByTime(200); });
    expect(caption().className).toContain('opacity-0');
    expect(caption().className).toContain('pointer-events-none');

    // Finger down on a button: nothing on the card changes yet (iOS would turn the tap
    // into a hover and send no click if a link appeared now).
    act(() => { button('Gostar')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(caption().className).toContain('opacity-0');

    act(() => button('Gostar')!.click());
    await flush();
    expect(mocks.like).toHaveBeenCalledTimes(1);
    expect(caption().className).toContain('opacity-100');
    expect(caption().className).not.toContain('transition-opacity');

    // And it still fades on the way out.
    act(() => { vi.advanceTimersByTime(CAPTION_VISIBLE_MS + 100); });
    expect(caption().className).toContain('opacity-0');
    expect(caption().className).toContain('transition-opacity');
  });

  it('listens with a native onclick on the card, so iOS sends the click for a tap on the bare video even in the modal', async () => {
    // ShortViewerModal portals the card to <body>, where React's listeners do not make WebKit
    // synthesise a click; React's no-op onclick for an onClick prop does.
    await render();
    const section = host.querySelector('section')!;
    expect(typeof section.onclick).toBe('function');
  });

  it('keeps an expanded caption on screen when the reader taps elsewhere on the card', async () => {
    vi.useFakeTimers();
    await render({ overrides: { caption: 'Uma legenda longa '.repeat(8) } });
    act(() => { [...host.querySelectorAll('button')].find((node) => node.textContent === 'mais')!.click(); });
    act(() => button('Gostar')!.click());
    await flush();
    act(() => { vi.advanceTimersByTime(CAPTION_VISIBLE_MS + 500); });
    expect(caption().className).toContain('opacity-100');
  });
});

describe('Short card sideways pull: a tap on a control stays a tap, a real pull still opens the Path', () => {
  beforeEach(() => {
    mocks.paths = { config: { paths_enabled: true, contextual_paths_enabled: true }, known: true };
  });

  it('leaves a touch that starts on a button alone, even when it rolls to the left', async () => {
    await render();
    const like = button('Gostar')!;
    touch('touchstart', like, 340, 420);
    const move = touch('touchmove', like, 326, 421);
    expect(move.defaultPrevented).toBe(false);
    touch('touchend', like, 326, 421);
  });

  it('takes a deliberate pull that starts on a control (the rail, the comment bar, the centre pause)', async () => {
    await render();
    const like = button('Gostar')!;
    touch('touchstart', like, 340, 420);
    expect(touch('touchmove', like, 326, 421).defaultPrevented).toBe(false);
    expect(touch('touchmove', like, 300, 423).defaultPrevented).toBe(true);
    touch('touchend', like, 300, 423);
  });

  it('still takes a deliberate pull that starts on the video', async () => {
    await render();
    const video = host.querySelector('[data-testid="player"]')!;
    touch('touchstart', video, 300, 400);
    const move = touch('touchmove', video, 270, 402);
    expect(move.defaultPrevented).toBe(true);
    touch('touchend', video, 270, 402);
  });

  it('sits edge-to-edge when the viewer modal covers BottomNav (home open, not /shorts)', async () => {
    const { ShortsChromeIdleProvider } = await import('./ShortsChromeIdle');
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <ShortsChromeIdleProvider edgeToEdge>
            <ShortCard
              short={SHORT}
              token={undefined}
              isActive
              isNear
              muted
              onToggleMuted={() => {}}
              surface="for_you"
              onDismiss={() => {}}
              onCountsChange={() => {}}
            />
          </ShortsChromeIdleProvider>
        </MemoryRouter>,
      );
    });
    const commentBar = host.querySelector('button[aria-label^="Comentários"]')!;
    expect(commentBar.getAttribute('data-testid')).toBe('short-comment-pill');
    expect(commentBar.textContent).toContain('Adicionar um comentário...');
    expect(commentBar.className).toContain('rounded-full');
    expect(commentBar.className).toContain('bg-black/55');
    expect(commentBar.className).toContain('bottom-[calc(0.25rem+env(safe-area-inset-bottom))]');
    expect(commentBar.className).not.toContain('bottom-[calc(3.875rem+env(safe-area-inset-bottom))]');
    expect(rail().className).toContain('bottom-[calc(4rem+env(safe-area-inset-bottom))]');
    expect(rail().className).not.toContain('bottom-[calc(9.125rem+env(safe-area-inset-bottom))]');
    const stage = host.querySelector('[data-testid="short-media-stage"]')!;
    expect(stage.className).toContain('top-0');
    expect(stage.className).toContain('bottom-[calc(3.5rem+env(safe-area-inset-bottom))]');
    expect(stage.className).not.toContain('bottom-[calc(7.125rem+env(safe-area-inset-bottom))]');
  });

  it('keeps BottomNav clearance when opened on a normal page without the viewer flag', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <ShortCard
            short={SHORT}
            token={undefined}
            isActive
            isNear
            muted
            onToggleMuted={() => {}}
            surface="for_you"
            onDismiss={() => {}}
            onCountsChange={() => {}}
          />
        </MemoryRouter>,
      );
    });
    const commentBar = host.querySelector('button[aria-label^="Comentários"]')!;
    expect(commentBar.className).toContain('bottom-[calc(3.875rem+env(safe-area-inset-bottom))]');
    const stage = host.querySelector('[data-testid="short-media-stage"]')!;
    expect(stage.className).toContain('bottom-[calc(7.125rem+env(safe-area-inset-bottom))]');
  });
});
