// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MentoringUpcomingSession } from '../../lib/socialApi';

const harness = vi.hoisted(() => ({
  navigate: vi.fn(),
  upcoming: { enabled: true, byBooking: new Map<string, MentoringUpcomingSession>() },
}));

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => harness.navigate,
}));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/socialApi', () => ({ mentoringApi: {} }));
// The one request a page makes is replaced; the phase logic underneath stays real.
vi.mock('../../lib/mentoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/mentoring')>()),
  useMentoringUpcoming: () => harness.upcoming,
}));

import { JoinSessionButton } from './JoinSessionButton';
import { LEAVE_GRACE_MS } from '../../lib/mentoring';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const BOOKING = '0b8c3a52-1111-4c4c-9a9a-123456789abc';
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** A session whose booked time is `startsIn` ms from now: the window opens ten minutes before it. */
function session(startsIn: number, status: string | null = null): MentoringUpcomingSession {
  const startsAt = Date.now() + startsIn;
  return { bookingId: BOOKING, role: 'client', startsAt: iso(startsAt), endsAt: iso(startsAt + 60 * MIN), joinOpensAt: iso(startsAt - 10 * MIN), status, counterpartName: 'Ana' };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
function render(props: { bookingId?: string; compact?: boolean; fill?: boolean } = {}) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(MemoryRouter, null, React.createElement(JoinSessionButton, { bookingId: BOOKING, ...props }))));
}
function setUpcoming(enabled: boolean, sessions: MentoringUpcomingSession[]) {
  harness.upcoming = { enabled, byBooking: new Map(sessions.map((s) => [s.bookingId, s])) };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  harness.navigate.mockReset();
  vi.useRealTimers();
});

describe('JoinSessionButton', () => {
  it('draws nothing while the feature is off, and nothing for a booking without a session', () => {
    setUpcoming(false, [session(0)]);
    render();
    expect(host.innerHTML).toBe('');
    setUpcoming(true, []);
    render({ bookingId: BOOKING });
    expect(host.innerHTML).toBe('');
  });

  it('is a quiet line with the start before the window, with no button', () => {
    setUpcoming(true, [session(30 * MIN)]);
    render();
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toContain('mentoringStartsAt');
  });

  it('is the primary button inside the window — blue with black bold type — and opens the session', () => {
    setUpcoming(true, [session(5 * MIN)]);
    render();
    const button = host.querySelector('button')!;
    expect(button).not.toBeNull();
    expect(button.textContent).toContain('mentoringJoin');
    expect(button.className).toContain('bg-[#1d9bf0]');
    expect(button.className).toContain('hover:bg-[#1a8cd8]');
    expect(button.className).toContain('text-black');
    expect(button.className).toContain('font-bold');
    expect(button.className).toContain('rounded-full');
    act(() => button.click());
    expect(harness.navigate).toHaveBeenCalledWith(`/session/${BOOKING}`);
  });

  it('stays open through the fifteen-minute grace, then reads "ended"; a closed row is ended at once', () => {
    setUpcoming(true, [session(-70 * MIN)]);
    render();
    expect(host.querySelector('button')).not.toBeNull();
    setUpcoming(true, [session(-80 * MIN)]);
    render();
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toContain('mentoringEnded');
    setUpcoming(true, [session(5 * MIN, 'closed')]);
    render();
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toContain('mentoringEnded');
  });

  it('compact is the icon control alone: only while open, labelled for a reader', () => {
    setUpcoming(true, [session(30 * MIN)]);
    render({ compact: true });
    expect(host.innerHTML).toBe('');
    setUpcoming(true, [session(0)]);
    render({ compact: true });
    const button = host.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('mentoringJoin');
    expect(button.textContent).toBe('');
    expect(button.className).toContain('bg-[#1d9bf0]');
    expect(button.className).toContain('text-black');
  });

  it('fill takes a slot of an action row like the buttons beside it, the line included; without it nothing stretches', () => {
    setUpcoming(true, [session(5 * MIN)]);
    render({ fill: true });
    const wrapper = host.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('flex-1 md:flex-none justify-center');
    expect(host.querySelector('button')!.className).toContain('w-full md:w-auto');
    setUpcoming(true, [session(30 * MIN)]);
    render({ fill: true });
    expect((host.firstElementChild as HTMLElement).className).toContain('flex-1 md:flex-none justify-center');
    setUpcoming(true, [session(5 * MIN)]);
    render();
    expect((host.firstElementChild as HTMLElement).className).not.toContain('flex-1');
    expect(host.querySelector('button')!.className).not.toContain('w-full');
  });

  it('turns into the button by itself when the window opens, without a reload', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-15T10:00:00Z'));
    // Opens in two seconds (booked for ten minutes and two seconds from now).
    setUpcoming(true, [session(10 * MIN + 2_000)]);
    render();
    expect(host.querySelector('button')).toBeNull();
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(host.querySelector('button')).not.toBeNull();
  });

  it('goes on by itself from open to "ended" too — the timer re-arms after the first change', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-15T10:00:00Z'));
    // Opens in two seconds and, grace included, is over two seconds after that.
    const now = Date.now();
    setUpcoming(true, [{ ...session(0), joinOpensAt: iso(now + 2_000), endsAt: iso(now + 4_000 - LEAVE_GRACE_MS) }]);
    render();
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toContain('mentoringStartsAt');
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(host.querySelector('button')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toContain('mentoringEnded');
  });
});
