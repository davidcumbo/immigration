// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callPath, clearActiveCall, clearCallEnd, endCall, getCallState, markCallShown, startCall, useCallState, type ActiveCall } from './activeCall';

const join = {
  authToken: 'jwt', role: 'client' as const, startsAt: '2026-10-17T22:00:00.000Z', endsAt: '2026-10-17T22:30:00.000Z',
  leaveAt: '2026-10-17T22:45:00.000Z', meetingId: 'm1', serviceTitle: 'Agendamento na VFS', counterpartName: 'Ana', counterpartAvatarUrl: null,
};
const call = (bookingId: string, readyAt = 1): ActiveCall => ({ bookingId, userId: 'u1', join, media: { audio: true, video: true }, deviceError: null, readyAt });

afterEach(() => clearActiveCall());

describe('the call in progress (lib/activeCall.ts)', () => {
  it('a ready ticket becomes the call; the screen marks itself shown; ending remembers why for the page', () => {
    startCall(call('b1'));
    expect(getCallState()).toMatchObject({ call: { bookingId: 'b1' }, shown: false, lastEnd: null });
    markCallShown('b1');
    expect(getCallState().shown).toBe(true);
    endCall('b1', 'failed');
    expect(getCallState()).toMatchObject({ call: null, shown: false, lastEnd: { bookingId: 'b1', reason: 'failed' } });
    clearCallEnd('b1');
    expect(getCallState().lastEnd).toBeNull();
  });

  it('one call at a time: a new one replaces the previous, which is no longer shown', () => {
    startCall(call('b1'));
    markCallShown('b1');
    startCall(call('b2'));
    expect(getCallState()).toMatchObject({ call: { bookingId: 'b2' }, shown: false });
  });

  it('another booking\'s end or shown mark never touches the call on', () => {
    startCall(call('b1'));
    endCall('b2', 'left');
    markCallShown('b2');
    expect(getCallState()).toMatchObject({ call: { bookingId: 'b1' }, shown: false, lastEnd: null });
    clearCallEnd('b2');
    expect(getCallState().call?.bookingId).toBe('b1');
  });

  it('redraws whoever reads it — the host and the session page — on every change, and stops when they unmount', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const seen = vi.fn();
    function Reader() {
      const state = useCallState();
      seen(state.call?.bookingId ?? null, state.shown);
      return null;
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(createElement(Reader)));
    expect(seen).toHaveBeenLastCalledWith(null, false);
    await act(async () => startCall(call('b1')));
    expect(seen).toHaveBeenLastCalledWith('b1', false);
    await act(async () => markCallShown('b1'));
    expect(seen).toHaveBeenLastCalledWith('b1', true);
    await act(async () => endCall('b1', 'left'));
    expect(seen).toHaveBeenLastCalledWith(null, false);
    await act(async () => root.unmount());
    const renders = seen.mock.calls.length;
    startCall(call('b2'));
    expect(seen.mock.calls.length).toBe(renders);
  });

  it('the full-screen route of a call is its session page', () => {
    expect(callPath('0b8c3a52-1111-4c4c-9a9a-123456789abc')).toBe('/session/0b8c3a52-1111-4c4c-9a9a-123456789abc');
  });
});
