// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextSession } from '../../../lib/nextSession';
import { readSource } from '../../../test/readSource';

/**
 * The session's countdown and clock (the owner, 2026-10-22): five minutes before, a glass
 * countdown with the red number and "Entrar" on both screens — into the call for video, into the
 * existing chat for the others; nothing starts before the time; the bar turns red near the end;
 * at the end it is over. Drawn here against a fixed clock, with the pulse's next session mocked.
 */

const mocks = vi.hoisted(() => ({ next: null as NextSession | null }));
vi.mock('../../../lib/nextSessionLive', () => ({ useNextSession: () => mocks.next }));
vi.mock('../../../lib/mentoring', () => ({
  serverNow: () => Date.now(),
  clampTimer: (ms: number) => Math.min(Math.max(ms, 0), 2_147_483_647),
}));
vi.mock('../../../lib/LanguageContext', () => {
  const language = { t: (key: string) => key, language: 'pt' };
  return { useLanguage: () => language };
});
vi.mock('../call/loadCallRuntime', () => ({ prefetchCall: () => undefined }));

import { SessionCountdownCard } from './SessionCountdownCard';
import { chatSessionOpen, SessionChatGate, SessionChatStrip, useChatSession } from './SessionChat';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const STARTS = Date.parse('2026-10-22T15:00:00Z');
const SESSION: NextSession = {
  bookingId: '33333333-3333-4333-8333-333333333333',
  startsAt: new Date(STARTS).toISOString(),
  endsAt: new Date(STARTS + 30 * 60_000).toISOString(),
  mode: 'video',
  role: 'client',
  businessId: '44444444-4444-4444-8444-444444444444',
  counterpartId: '55555555-5555-4555-8555-555555555555',
  counterpartName: 'Ana',
  serviceTitle: 'Consulta de visto',
};

let container: HTMLDivElement;
let root: Root;

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function render(node: React.ReactNode) {
  act(() => {
    root.render(<MemoryRouter initialEntries={['/']}>{node}<Where /></MemoryRouter>);
  });
}

const where = () => container.querySelector('[data-testid="where"]')?.textContent;
const text = () => container.textContent ?? '';

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.next = null;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('the countdown card', () => {
  it('counts down the last five minutes in red on the dark glass, a second at a time', () => {
    vi.setSystemTime(STARTS - 4 * 60_000 - 1_000);
    render(<SessionCountdownCard session={SESSION} phase="countdown" />);
    const number = container.querySelector('.session-dial-number');
    expect(number?.textContent).toBe('4:01');
    expect(number?.className).toContain('text-error');
    // Dark glass with the veil made for red: legible over a bright picture or a white page.
    expect(container.querySelector('.session-dial')?.className).toContain('ui-liquid ui-liquid--dark ui-liquid--float ui-liquid--alert');
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(container.querySelector('.session-dial-number')?.textContent).toBe('3:59');
    expect(text()).toContain('Consulta de visto');
    expect(text()).toContain('sessionWith');
  });

  it('in the last minute, the seconds alone — as the film leader', () => {
    vi.setSystemTime(STARTS - 9_000);
    render(<SessionCountdownCard session={SESSION} phase="countdown" />);
    expect(container.querySelector('.session-dial-number')?.textContent).toBe('9');
  });

  it('"Entrar" opens the call for a video session', () => {
    vi.setSystemTime(STARTS - 60_000);
    render(<SessionCountdownCard session={SESSION} phase="countdown" />);
    act(() => { [...container.querySelectorAll('button')].find((b) => b.textContent === 'sessionEnter')?.click(); });
    expect(where()).toBe(`/session/${SESSION.bookingId}`);
  });

  it('"Entrar" opens the existing chat for any other session, marked with the booking', () => {
    vi.setSystemTime(STARTS - 60_000);
    render(<SessionCountdownCard session={{ ...SESSION, mode: 'standard' }} phase="countdown" />);
    act(() => { [...container.querySelectorAll('button')].find((b) => b.textContent === 'sessionEnter')?.click(); });
    expect(where()).toBe(`/messages?type=user&id=${SESSION.counterpartId}&session=${SESSION.bookingId}`);
  });

  it('folds into a small pill that still counts, and opens again on a tap', () => {
    vi.setSystemTime(STARTS - 90_000);
    render(<SessionCountdownCard session={{ ...SESSION, bookingId: '66666666-6666-4666-8666-666666666666' }} phase="countdown" />);
    act(() => { container.querySelector<HTMLButtonElement>('button[aria-label="sessionFold"]')?.click(); });
    expect(container.querySelector('section')).toBeNull();
    const pill = container.querySelector('button');
    expect(pill?.textContent).toContain('1:30');
    act(() => { pill?.click(); });
    expect(container.querySelector('section')).not.toBeNull();
  });
});

describe('the session in the existing chat', () => {
  function Probe({ bookingId, counterpartId }: { bookingId: string | null; counterpartId: string | null }) {
    const session = useChatSession(bookingId, counterpartId);
    return <output data-testid="session">{session ? session.bookingId : 'none'}</output>;
  }
  const seen = () => container.querySelector('[data-testid="session"]')?.textContent;

  it('is the pulse\'s next session only for that booking with that person', () => {
    vi.setSystemTime(STARTS - 60_000);
    mocks.next = SESSION;
    render(<Probe bookingId={SESSION.bookingId} counterpartId={SESSION.counterpartId} />);
    expect(seen()).toBe(SESSION.bookingId);
    render(<Probe bookingId={SESSION.bookingId} counterpartId="77777777-7777-4777-8777-777777777777" />);
    expect(seen()).toBe('none');
    render(<Probe bookingId={null} counterpartId={SESSION.counterpartId} />);
    expect(seen()).toBe('none');
  });

  it('is held past its end, after the pulse has moved on — and dropped when it vanished before its end', () => {
    vi.setSystemTime(STARTS + 10 * 60_000);
    mocks.next = SESSION;
    render(<Probe bookingId={SESSION.bookingId} counterpartId={SESSION.counterpartId} />);
    // Cancelled mid-way: the pulse drops it before its end, and the chat is just the chat.
    mocks.next = null;
    render(<Probe bookingId={SESSION.bookingId} counterpartId={SESSION.counterpartId} />);
    expect(seen()).toBe('none');
    // Seen again, then the end passes and the pulse moves on: the end still reads as the end.
    mocks.next = SESSION;
    render(<Probe bookingId={SESSION.bookingId} counterpartId={SESSION.counterpartId} />);
    vi.setSystemTime(STARTS + 31 * 60_000);
    mocks.next = null;
    render(<Probe bookingId={SESSION.bookingId} counterpartId={SESSION.counterpartId} />);
    expect(seen()).toBe(SESSION.bookingId);
  });

  it('the message box is open only while the session runs', () => {
    expect(chatSessionOpen('idle')).toBe(false);
    expect(chatSessionOpen('countdown')).toBe(false);
    expect(chatSessionOpen('live')).toBe(true);
    expect(chatSessionOpen('ending')).toBe(true);
    expect(chatSessionOpen('over')).toBe(false);
    expect(chatSessionOpen(null)).toBe(false);
  });

  it('before the start: the countdown and the hour the chat opens; after the end: that it ended', () => {
    vi.setSystemTime(STARTS - 30_000);
    render(<SessionChatGate session={SESSION} phase="countdown" />);
    expect(container.querySelector('.session-dial-number')?.textContent).toBe('30');
    expect(text()).toContain('sessionChatOpensAt');
    render(<SessionChatGate session={SESSION} phase="over" />);
    expect(container.querySelector('.session-dial')).toBeNull();
    expect(text()).toContain('mentoringEndedMessage');
  });

  it('the strip under the header: the time at the end of the line, red in the last five minutes', () => {
    vi.setSystemTime(STARTS + 10 * 60_000);
    render(<SessionChatStrip session={SESSION} phase="live" />);
    expect(text()).toContain('20:00');
    expect(container.querySelector('.session-bar-fill')?.getAttribute('data-ending')).toBeNull();
    vi.setSystemTime(STARTS + 26 * 60_000);
    render(<SessionChatStrip session={SESSION} phase="ending" />);
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(container.querySelector('.session-bar-fill')?.getAttribute('data-ending')).toBe('true');
    expect(container.querySelector('.text-error')?.textContent).toBe('3:59');
  });
});

describe('wired where it belongs', () => {
  it('one mount in App, above the routes; the card fetched only when it shows', () => {
    expect(readSource('src/App.tsx')).toContain('{session && <SessionCountdownHost />}');
    const host = readSource('src/components/mentoring/session/SessionCountdownHost.tsx');
    expect(host).toContain("const SessionCountdownCard = lazy(() => import('./SessionCountdownCard')");
    expect(host).toContain("if (!session || !phase || phase === 'idle' || phase === 'over') return null;");
    // Never over the session itself: its call's page, its chat, its call minimised once it runs. A call
    // minimised before the start has no countdown of its own, so the card stays until the start.
    expect(host).toContain("if (call?.bookingId === session.bookingId && phase !== 'countdown') return null;");
    expect(host).toContain('if (location.pathname.toLowerCase() === callPath(session.bookingId).toLowerCase()) return null;');
  });

  it('the chat reads the booking from its address and closes the message box outside the session', () => {
    const page = readSource('src/pages/MessagesPage.tsx');
    expect(page).toContain("searchParams.get('session')?.toLowerCase() ?? null,");
    expect(page).toContain('<SessionChatStrip session={chatSession} phase={chatSessionPhase} />');
    expect(page).toContain(') : chatSession && chatSessionPhase && !chatSessionOpen(chatSessionPhase) ? (');
  });

  it('no red, yellow or glowing decoration; red only through the error token (AGENTS.md)', () => {
    for (const file of ['CountdownDial.tsx', 'SessionCountdownCard.tsx', 'SessionCountdownHost.tsx', 'SessionTimeLine.tsx', 'SessionChat.tsx', 'session.css']) {
      expect(readSource(`src/components/mentoring/session/${file}`), file)
        .not.toMatch(/(bg|text|border|ring|shadow)-(red|rose|yellow|amber|orange)-|#ff0000|#ff5a5f|#c81e1e|drop-shadow-\[0_0/i);
    }
    expect(readSource('src/components/mentoring/session/session.css')).toContain('.session-bar-fill[data-ending="true"] { background: var(--color-error); }');
  });
});
