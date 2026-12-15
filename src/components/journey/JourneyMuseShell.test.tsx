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
        conversations={[{ id: 'c1', title: 'Casa em Toronto', updatedAt: Date.now() }]}
        activeConversationId="c1"
        surface="chat"
        showEmptyHome={false}
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
        onSignOut={() => undefined}
        search=""
        onSearchChange={() => undefined}
        header={<div data-testid="platform-header">platform header</div>}
      >
        <div data-testid="chat-body">chat body</div>
      </JourneyMuseShell>,
    );

    expect(host.textContent).toContain('journeyMuseNewChat');
    expect(host.textContent).toContain('Casa em Toronto');
    expect(host.textContent).toContain('turismo');
    expect(host.textContent).toContain('jobs');
    expect(host.querySelector('[data-testid="platform-header"]')?.textContent).toBe('platform header');
    expect(host.querySelector('.journey-muse__top')).toBeNull();
    expect(host.querySelector('[data-testid="chat-body"]')?.textContent).toBe('chat body');
  });

  it('keeps children visible when empty-home chips are shown (no feature loss)', () => {
    render(
      <JourneyMuseShell
        userId="11111111-1111-4111-8111-111111111111"
        userName="Ana"
        avatar={<span>A</span>}
        conversations={[]}
        activeConversationId={null}
        surface="chat"
        showEmptyHome
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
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

  it('hosts the platform PageHeader slot without drawing a Muse top bar', () => {
    const openMenuSpy = vi.fn();
    render(
      <JourneyMuseShell
        userId="11111111-1111-4111-8111-111111111111"
        userName="Ana"
        avatar={<span>A</span>}
        conversations={[]}
        activeConversationId={null}
        surface="library"
        showEmptyHome={false}
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
        onSignOut={() => undefined}
        search=""
        onSearchChange={() => undefined}
        header={({ openMenu }) => (
          <div data-testid="platform-header">
            <button type="button" aria-label="open-menu" onClick={() => { openMenuSpy(); openMenu(); }}>menu</button>
            <span>myJourney</span>
          </div>
        )}
      >
        <div data-testid="library-hub">hub</div>
      </JourneyMuseShell>,
    );

    expect(host.querySelector('.journey-muse__top')).toBeNull();
    expect(host.querySelector('[data-testid="platform-header"]')?.textContent).toContain('myJourney');
    const menu = host.querySelector('button[aria-label="open-menu"]');
    expect(menu).toBeTruthy();
    act(() => { menu?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(openMenuSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the Muse shell viewport-bound so the body column can scroll', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const path = require('node:path') as typeof import('node:path');
    const css = fs.readFileSync(path.join(process.cwd(), 'src/components/journey/journeyMuse.css'), 'utf8');
    expect(css).toMatch(/\.journey-muse\s*\{[^}]*height:\s*100dvh/s);
    expect(css).toMatch(/\.journey-muse__body\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).toMatch(/\.journey-muse__main\s*\{[^}]*min-height:\s*0/s);
  });

  it('keeps the Muse travel footer when the Panfilo chat page fills the Painel body', () => {
    render(
      <JourneyMuseShell
        userId="11111111-1111-4111-8111-111111111111"
        userName="Ana"
        avatar={<span>A</span>}
        conversations={[]}
        activeConversationId={null}
        surface="chat"
        showEmptyHome={false}
        chatFocus
        onSurfaceChange={() => undefined}
        onNewChat={() => undefined}
        onOpenConversation={() => undefined}
        onQuickStart={() => undefined}
        onSignOut={() => undefined}
        search=""
        onSearchChange={() => undefined}
        header={null}
      >
        <div data-testid="chat-page">chat</div>
      </JourneyMuseShell>,
    );
    expect(host.querySelector('.journey-muse--chat-focus')).toBeTruthy();
    expect(host.querySelector('.journey-muse__bottom')).toBeTruthy();
    expect(host.querySelector('.journey-muse__bottom-bar')).toBeTruthy();
  });
});
