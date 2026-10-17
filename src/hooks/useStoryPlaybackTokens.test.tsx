// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStoryPlaybackTokens } from './useStoryPlaybackTokens';
const mint = vi.hoisted(() => vi.fn<(_ids: string[]) => Promise<Record<string, { exp: number; sig: string }>>>(async () => ({})));
vi.mock('../lib/storyVideoUpload', () => ({ fetchStoryPlaybackTokens: mint }));
const stories = Array.from({ length: 100 }, (_, i) => ({ id: String(i), media_type: 'video' }));
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, client: QueryClient;
let current: ReturnType<typeof useStoryPlaybackTokens>;
function Viewer({ id }: { id: string | null }) {
  current = useStoryPlaybackTokens(stories, id);
  const { tokens } = current;
  return <span>{Object.keys(tokens).length}</span>;
}
async function render(id: string | null) {
  await act(async () => { root.render(<QueryClientProvider client={client}><Viewer id={id} /></QueryClientProvider>); });
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mint.mockReset().mockResolvedValue({}); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
it('keeps overlapping playback continuous while the next batch loads, then honors refusals', async () => {
  const exp = Math.floor(Date.now() / 1000) + 5400;
  const first = Object.fromEntries(stories.slice(0, 16).map(story => [story.id, { exp, sig: 'first' }]));
  let finish!: (tokens: Record<string, { exp: number; sig: string }>) => void;
  mint.mockResolvedValueOnce(first).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render('0');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await render('8');
  expect(current.tokens['8']?.sig).toBe('first');
  await act(async () => { finish({ '8': { exp: exp + 1, sig: 'refreshed' } }); await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(current.tokens['8']?.sig).toBe('first'); // The live video's src stays stable.
  expect(current.tokens['9']).toBeUndefined(); // An authoritative omission wins.
  mint.mockResolvedValueOnce({ '8': { exp: exp + 2, sig: 'retry' } });
  await act(async () => { current.retryOnError('8'); await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(current.tokens['8']?.sig).toBe('retry');
});
it('never carries an expired token into a pending batch', async () => {
  mint.mockResolvedValueOnce({ '8': { exp: Math.floor(Date.now() / 1000) - 1, sig: 'expired' } })
    .mockImplementationOnce(() => new Promise(() => {}));
  await render('0');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await render('8');
  expect(current.tokens['8']).toBeUndefined();
});
it('stops active playback when the next batch explicitly omits its previously valid token', async () => {
  const exp = Math.floor(Date.now() / 1000) + 5400;
  let finish!: (tokens: Record<string, { exp: number; sig: string }>) => void;
  mint.mockResolvedValueOnce({ '8': { exp, sig: 'first' } })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render('0');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await render('8');
  expect(current.tokens['8']?.sig).toBe('first');
  await act(async () => { finish({}); await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(current.tokens['8']).toBeUndefined();
});
afterEach(() => { act(() => root.unmount()); client.clear(); host.remove(); });
it('does no work while closed, then authorizes a bounded batch reused across swipes', async () => {
  await render(null); expect(mint).not.toHaveBeenCalled();
  await render('0'); expect(mint).toHaveBeenCalledTimes(1); expect(mint.mock.calls[0][0]).toHaveLength(16);
  for (const id of ['1', '2', '3', '4', '5', '6', '7']) await render(id);
  expect(mint).toHaveBeenCalledTimes(1);
  await render('8'); expect(mint).toHaveBeenCalledTimes(2);
  expect(mint.mock.calls[1][0]).toEqual(stories.slice(8, 24).map(story => story.id));
  expect(host.textContent).toBe('0'); // A refusal remains a refusal.
  await render(null); expect(mint).toHaveBeenCalledTimes(2);
});
