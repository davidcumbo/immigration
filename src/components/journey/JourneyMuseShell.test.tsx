/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'pt' }),
}));

import { JourneyMuseShell } from './JourneyMuseShell';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (node: React.ReactNode) => act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));

describe('JourneyMuseShell', () => {
  it('renders sidebar explore shortcuts, history and the chat body', () => {
    render(
      <JourneyMuseShell
        userId="11111111-1111-4111-8111-111111111111"
        userName="Ana"
        avatar={<span>A</span>}
        conversationTitle="Casa em Toronto"
        processSubtitle="Canada · work"
        conversations={[{ id: 'c1', title: 'Casa em Toronto', updatedAt: Date.now() }]}
        activeConversationId="c1"
        surface="chat"
        showEmptyHome={false}
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
        onAttachDocuments={() => undefined}
        onSignOut={() => undefined}
        search=""
        onSearchChange={() => undefined}
      >
        <div data-testid="chat-body">chat body</div>
      </JourneyMuseShell>,
    );

    expect(host.textContent).toContain('journeyMuseNewChat');
    expect(host.textContent).toContain('Casa em Toronto');
    expect(host.textContent).toContain('turismo');
    expect(host.textContent).toContain('jobs');
    expect(host.querySelector('[data-testid="chat-body"]')?.textContent).toBe('chat body');
  });

  it('keeps children visible when empty-home chips are shown (no feature loss)', () => {
    render(
      <JourneyMuseShell
        userId="11111111-1111-4111-8111-111111111111"
        userName="Ana"
        avatar={<span>A</span>}
        conversationTitle="Panfilo.ai"
        processSubtitle=""
        conversations={[]}
        activeConversationId={null}
        surface="chat"
        showEmptyHome
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
        onAttachDocuments={() => undefined}
        onSignOut={() => undefined}
        onOpenProfile={() => undefined}
        search=""
        onSearchChange={() => undefined}
      >
        <div data-testid="entry-flow">entry flow</div>
      </JourneyMuseShell>,
    );

    expect(host.textContent).toContain('journeyMuseEmptyTitle');
    expect(host.querySelector('[data-testid="entry-flow"]')?.textContent).toBe('entry flow');
  });

  it('uses a single Muse top bar on Library with restart (no second PageHeader title)', () => {
    const onRestart = vi.fn();
    render(
      <JourneyMuseShell
        userId="11111111-1111-4111-8111-111111111111"
        userName="Ana"
        avatar={<span>A</span>}
        conversationTitle="myJourney"
        processSubtitle=""
        conversations={[]}
        activeConversationId={null}
        surface="library"
        showEmptyHome={false}
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
        onAttachDocuments={() => undefined}
        onSignOut={() => undefined}
        onRestartProcess={onRestart}
        search=""
        onSearchChange={() => undefined}
      >
        <div data-testid="library-hub">hub</div>
      </JourneyMuseShell>,
    );

    expect(host.querySelectorAll('.journey-muse__top')).toHaveLength(1);
    expect(host.textContent).toContain('myJourney');
    const restart = host.querySelector('button[aria-label="restartProcess"]');
    expect(restart).toBeTruthy();
    act(() => { restart?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onRestart).toHaveBeenCalledTimes(1);
  });
});
