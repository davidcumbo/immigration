// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const client = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../lib/aiAssistantClient', () => ({ getJourneyConversation: client.get }));

import { usePanfiloConversationStarted } from './usePanfiloConversationStarted';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
function Probe({ enabled }: { enabled: boolean }) {
  return <p data-testid="started">{String(usePanfiloConversationStarted(enabled))}</p>;
}
const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); };
function render(enabled: boolean) {
  act(() => root.render(<QueryClientProvider client={new QueryClient()}><Probe enabled={enabled} /></QueryClientProvider>));
}
beforeEach(() => { client.get.mockReset(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('has the member begun the conversation with Panfilo.ai?', () => {
  it('asks for the oldest line only, once, and says yes when a conversation exists', async () => {
    client.get.mockResolvedValue({ available: true, conversation: { id: 'c1', title: '', truncated: true, messages: [] } });
    render(true);
    await flush();
    expect(client.get).toHaveBeenCalledTimes(1);
    expect(client.get).toHaveBeenCalledWith('discovery', { messages: 1 });
    expect(host.querySelector('[data-testid="started"]')?.textContent).toBe('true');
  });

  it('says no for no conversation, for an assistant that is off, and when the request fails', async () => {
    client.get.mockResolvedValueOnce({ available: true, conversation: null });
    render(true); await flush();
    expect(host.querySelector('[data-testid="started"]')?.textContent).toBe('false');
    act(() => root.unmount()); root = createRoot(host);
    client.get.mockResolvedValueOnce({ available: false });
    render(true); await flush();
    expect(host.querySelector('[data-testid="started"]')?.textContent).toBe('false');
    act(() => root.unmount()); root = createRoot(host);
    client.get.mockRejectedValueOnce(new Error('network'));
    render(true); await flush();
    expect(host.querySelector('[data-testid="started"]')?.textContent).toBe('false');
  });

  it('asks nothing while disabled', async () => {
    render(false);
    await flush();
    expect(client.get).not.toHaveBeenCalled();
  });

  it('is private to the viewer: never persisted, cleared by the Painel when it is left', () => {
    expect(readSource('src/lib/queryKeys.ts')).toContain("conversationStarted: (viewerId: ViewerId) => viewerScoped(['panfilo', 'conversation-started'], viewerId),");
    expect(readSource('src/pages/MyJourneyPage.tsx')).toContain('queryKey: queryKeys.panfilo.all');
  });
});
