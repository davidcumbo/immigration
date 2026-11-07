import { useSyncExternalStore } from 'react';
import type { DeviceErrorKey, StoredJoin } from './mentoring';

/**
 * The video call in progress, if any — the one piece of state that lets a call outlive the page
 * that opened it (the owner, 2026-10-17: "o usuário pode minimizar o vídeo" — the call carries on
 * in the floating call window).
 *
 * The session page (/session/:bookingId) only resolves the ticket. Once the Worker says ready, it
 * hands the call to this store, and the host mounted once for the whole app
 * (components/mentoring/call/ActiveCallHost.tsx) draws it: full screen while the person is on that
 * session's page, a small floating window everywhere else. Leaving the page — Back, a link, the
 * minimise button — therefore never hangs up; only "End call", the session's end, the other side
 * or a sign-out does.
 *
 * Memory only, like the token it carries (lib/mentoring.ts): never React Query, never storage.
 * A reload ends the call; opening the session again rejoins at once with the Worker's answer.
 */

export interface ActiveCall {
  bookingId: string;
  /** The account the token was minted for; the host draws nothing for anyone else. */
  userId: string;
  join: StoredJoin;
  /** What the device check allowed, read once when the SDK starts, and what it could not get. */
  media: { audio: boolean; video: boolean };
  deviceError: DeviceErrorKey | null;
  /** Server-clock moment the ready answer arrived (the leave schedule's grace). */
  readyAt: number;
}

/** Why the last call of a booking ended, for the session page to say so ('left' says nothing). */
export type CallEndReason = 'left' | 'failed' | 'removed' | 'timeUp';

interface CallState {
  call: ActiveCall | null;
  /** The call screen is up: the session page stops drawing its lobby under it (no frame of nothing between the two). */
  shown: boolean;
  lastEnd: { bookingId: string; reason: CallEndReason } | null;
}

let state: CallState = { call: null, shown: false, lastEnd: null };
const listeners = new Set<() => void>();

function set(next: CallState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The route that shows a call full screen. */
export const callPath = (bookingId: string): string => `/session/${encodeURIComponent(bookingId)}`;

/** A ready ticket becomes the call; one call at a time, so a new one replaces (and so ends) the previous. */
export function startCall(call: ActiveCall): void {
  set({ call, shown: false, lastEnd: null });
}

/** The runtime's first paint of the call: from here the session page draws nothing under it. */
export function markCallShown(bookingId: string): void {
  if (state.call?.bookingId === bookingId && !state.shown) set({ ...state, shown: true });
}

/** Ends the call of `bookingId` (no-op for another booking's), remembering why for its page. */
export function endCall(bookingId: string, reason: CallEndReason): void {
  if (state.call?.bookingId !== bookingId) return;
  set({ call: null, shown: false, lastEnd: { bookingId, reason } });
}

/** Sign-out and account switch (AuthContext): no call survives the account that made it. */
export function clearActiveCall(): void {
  if (state.call || state.lastEnd) set({ call: null, shown: false, lastEnd: null });
}

/** The page has shown the outcome; a later visit starts clean. */
export function clearCallEnd(bookingId: string): void {
  if (state.lastEnd?.bookingId === bookingId) set({ ...state, lastEnd: null });
}

export function getCallState(): Readonly<CallState> {
  return state;
}

export function useCallState(): Readonly<CallState> {
  return useSyncExternalStore(subscribe, getCallState, getCallState);
}
