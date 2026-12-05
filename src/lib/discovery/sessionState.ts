/**
 * This visit, as it happens.
 *
 * The 7-day record comes from the engine, but the two things that matter most to the next
 * screenful are seconds old: how far this scroll has gone, and whether the reader has just
 * dismissed something. Both are known only here, and neither is worth a request — a dismissal
 * already writes its own event through the recommendation signals buffer (§33); this is the
 * same action read locally so the cadence reacts now rather than on the next visit.
 *
 * In memory only, for the lifetime of the tab: nothing here is written to storage. A counter
 * of "suggestions this person refused" is a statement about them, and the device's disk is not
 * where it belongs (the same rule that keeps rankings out of the persisted query cache).
 */

import { EMPTY_DISCOVERY_SESSION, type DiscoverySessionState } from './types';

let state: DiscoverySessionState = EMPTY_DISCOVERY_SESSION;
const listeners = new Set<() => void>();

function publish(next: DiscoverySessionState): void {
  state = next;
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // A subscriber that throws must not stop the others, nor the click that caused this.
    }
  }
}

export function readDiscoverySession(): DiscoverySessionState {
  return state;
}

export function subscribeDiscoverySession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * How deep this scroll has gone. Monotonic: paging back up does not undo a long session, and
 * a smaller number (a refresh, a shorter page) never lowers it.
 */
export function observeDiscoveryDepth(items: number): void {
  if (!Number.isFinite(items) || items <= state.depth) return;
  publish({ ...state, depth: Math.floor(items) });
}

/** The reader refused a suggestion: an X on a card, or "não me interessa" on a suggested post. */
export function recordDiscoveryDismissal(): void {
  publish({ ...state, dismissals: state.dismissals + 1 });
}

/** The reader took a suggestion: accompanied, joined, or opened it. */
export function recordDiscoveryEngagement(): void {
  publish({ ...state, engagements: state.engagements + 1 });
}

/**
 * The surfaces where an action is a statement about DISCOVERY.
 *
 * Accompanying somebody from a suggestion rail says "more of this". Accompanying them from
 * their own profile, or from a chat, says nothing about suggestions at all — counting it would
 * teach the cadence that every follow on the platform was its own doing.
 */
const DISCOVERY_SURFACES = new Set([
  'home_feed', 'people', 'communities', 'stories', 'shorts', 'topics', 'places', 'explorers',
]);

export function isDiscoverySurface(surface: string | undefined): boolean {
  return Boolean(surface && DISCOVERY_SURFACES.has(surface));
}

/**
 * Forgets this visit.
 *
 * Called when the account changes in the same tab: "this person dismissed three suggestions"
 * is about one person, and carrying it into the next session would quietly suppress discovery
 * for somebody who never asked for that.
 */
export function resetDiscoverySession(): void {
  publish(EMPTY_DISCOVERY_SESSION);
}

/** Test seam. Not used in production code. */
export function __resetDiscoverySessionForTest(): void {
  state = EMPTY_DISCOVERY_SESSION;
  listeners.clear();
}
