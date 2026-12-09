import { useSyncExternalStore } from 'react';
import { PANFILO_START_MAX_LENGTH } from './panfiloLaunch';

/**
 * The Painel de Viagem Panfilo.ai chat in progress — the store that lets it outlive the page
 * (minimise to a floating window, keep the turn running, expand back to full screen on /my-journey).
 *
 * Memory only, like lib/activeCall.ts: never React Query, never storage. A sign-out clears it.
 */

export const journeyPanfiloPath = '/my-journey';

export interface ActivePanfiloChat {
  userId: string;
  /**
   * First user message to auto-send once the live KeepAlive turn is ready (CV / Destinos / Home).
   * Cleared only after send accepts — never dropped on IDLE facade races.
   */
  pendingLaunchMessage?: string;
  /**
   * Vacancy UUID for a CV-for-job hand-over — sent to the Worker as `jobId`, never shown in the bubble.
   */
  pendingLaunchJobId?: string;
}

interface PanfiloChatState {
  chat: ActivePanfiloChat | null;
  /** Full screen on the journey route vs the floating mini everywhere else. */
  expanded: boolean;
  /**
   * The view a tap asked for, ahead of the route: React Router holds a navigation until the page
   * it leads to has loaded, so minimise and the floating window's tap switch the view at once,
   * and the route catches up. Cleared as soon as it does.
   */
  requestedView: 'stage' | 'mini' | null;
}

let state: PanfiloChatState = { chat: null, expanded: true, requestedView: null };
const listeners = new Set<() => void>();

function set(next: PanfiloChatState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function boundLaunchMessage(message: string): string {
  return message.trim().slice(0, PANFILO_START_MAX_LENGTH);
}

export function isJourneyPanfiloPath(pathname: string): boolean {
  return pathname === journeyPanfiloPath || pathname.toLowerCase() === journeyPanfiloPath;
}

/**
 * The journey chat opens full screen by default.
 * Optional `launchMessage` is queued until KeepAlive's live `send` accepts it; later opens for
 * the same user without a message keep any message still waiting.
 * Optional `launchJobId` rides with that hand-over for the Worker (never drawn in the bubble).
 */
export function openPanfiloJourneyChat(
  userId: string,
  options?: { launchMessage?: string; launchJobId?: string },
): void {
  const incoming = typeof options?.launchMessage === 'string' ? boundLaunchMessage(options.launchMessage) : '';
  const sameUser = state.chat?.userId === userId;
  const kept = sameUser ? state.chat?.pendingLaunchMessage : undefined;
  const pendingLaunchMessage = incoming || kept;
  const incomingJob = typeof options?.launchJobId === 'string' ? options.launchJobId.trim().toLowerCase() : '';
  const keptJob = sameUser ? state.chat?.pendingLaunchJobId : undefined;
  const pendingLaunchJobId = (incomingJob || keptJob) || undefined;
  set({
    chat: pendingLaunchMessage
      ? { userId, pendingLaunchMessage, ...(pendingLaunchJobId ? { pendingLaunchJobId } : {}) }
      : { userId },
    expanded: true,
    requestedView: null,
  });
}

/** Drop the queued hand-over only after a successful send (or when the chat ends). */
export function clearPanfiloLaunchMessage(): void {
  if (!state.chat?.pendingLaunchMessage && !state.chat?.pendingLaunchJobId) return;
  set({ ...state, chat: { userId: state.chat.userId } });
}

export function endPanfiloJourneyChat(): void {
  if (!state.chat) return;
  set({ chat: null, expanded: true, requestedView: null });
}

export function minimizePanfiloJourneyChat(): void {
  if (!state.chat) return;
  set({ ...state, expanded: false, requestedView: 'mini' });
}

export function expandPanfiloJourneyChat(): void {
  if (!state.chat) return;
  set({ ...state, expanded: true, requestedView: 'stage' });
}

/** Route caught up with the optimistic view. */
export function clearPanfiloRequestedView(): void {
  if (state.requestedView !== null) set({ ...state, requestedView: null });
}

/** Sign-out and account switch: no chat survives the account that made it. */
export function clearActivePanfiloChat(): void {
  if (state.chat) set({ chat: null, expanded: true, requestedView: null });
}

export function getPanfiloChatState(): Readonly<PanfiloChatState> {
  return state;
}

export function usePanfiloChatState(): Readonly<PanfiloChatState> {
  return useSyncExternalStore(subscribe, getPanfiloChatState, getPanfiloChatState);
}

/** Full screen on /my-journey while expanded; otherwise the host draws the mini. */
export function panfiloJourneyShowsStage(pathname: string, chatState = state): boolean {
  if (!chatState.chat) return false;
  if (chatState.requestedView === 'mini') return false;
  if (chatState.requestedView === 'stage') return true;
  return chatState.expanded && isJourneyPanfiloPath(pathname);
}