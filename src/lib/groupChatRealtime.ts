/**
 * Group chat: putting an arriving message on screen without asking the server about it.
 *
 * WHY THIS EXISTS
 * ----------------
 * A group message reaches every member who has the group open, at the same moment. Whatever
 * each of those browsers does in response is multiplied by the size of the room — so it is
 * the most expensive place in the app to make a request.
 *
 * The page used to make TWO per arriving message, per member:
 *
 *   1. `auth.getUser()` — a round trip to the Auth server, to learn the viewer's own id,
 *      which the session already holds;
 *   2. a re-read of the message row by id, to get one thing the Realtime payload lacks: the
 *      sender's display name.
 *
 * One message into a room of 1,000 open tabs was 2,000 requests. Both are gone: the viewer
 * id comes from the session, and the sender's name comes from the cache below — which
 * already knows everyone whose messages are on screen, so the common case costs nothing and
 * a first-time speaker costs one small request per browser, once.
 *
 * Pure (the lookup is injected), so the "at most once per sender" rule can be tested.
 */

export interface SenderNameCache {
  /** Records a name learned for free — from a page of messages that joined the sender. */
  remember(senderId: string | null | undefined, name: string | null | undefined): void;
  /** The sender's display name. Calls the lookup at most once per sender, however many messages arrive. */
  resolve(senderId: string): Promise<string | null>;
  /** undefined = never seen; null = seen, has no name. */
  peek(senderId: string): string | null | undefined;
}

export function createSenderNameCache(lookup: (senderId: string) => Promise<string | null>): SenderNameCache {
  const names = new Map<string, string | null>();
  const inFlight = new Map<string, Promise<string | null>>();

  return {
    remember(senderId, name) {
      if (!senderId) return;
      // A name already known is not overwritten by "no name": a row whose joined profile
      // came back empty says less than one that came back filled.
      if (name) names.set(senderId, name);
      else if (!names.has(senderId)) names.set(senderId, null);
    },

    peek: (senderId) => names.get(senderId),

    resolve(senderId) {
      if (names.has(senderId)) return Promise.resolve(names.get(senderId) ?? null);
      const pending = inFlight.get(senderId);
      if (pending) return pending;

      const request = lookup(senderId)
        .then(
          (name) => {
            names.set(senderId, name ?? null);
            return name ?? null;
          },
          // A failed lookup is not remembered: the bubble shows the fallback name now, and
          // this sender's next message simply asks again.
          () => null,
        )
        .finally(() => { inFlight.delete(senderId); });
      inFlight.set(senderId, request);
      return request;
    },
  };
}

/** The columns a message bubble is drawn from. */
export interface GroupMessageRow {
  id: string;
  sender_id: string;
  created_at: string;
  type: string;
  text: string | null;
  [column: string]: unknown;
}

/**
 * Whether a Realtime payload can be drawn as it stands.
 *
 * Normally it can: an INSERT carries the whole row. The exception is a payload over
 * Realtime's size limit, which arrives with its long values stripped (and an `errors`
 * entry) — the caller then falls back to reading that one row by id.
 */
export function isUsableRealtimeRow(row: unknown): row is GroupMessageRow {
  if (!row || typeof row !== 'object') return false;
  const candidate = row as Record<string, unknown>;
  return typeof candidate.id === 'string'
    && typeof candidate.sender_id === 'string'
    && typeof candidate.created_at === 'string'
    && typeof candidate.type === 'string'
    && 'text' in candidate;
}

/**
 * Appends one arriving message to the chronological list.
 *
 * Returns the SAME array when the message is already there (a reconnect can replay one).
 * Messages are normally appended in arrival order; the sort only runs when two arrive out
 * of order — which happens when the earlier one waited on a name lookup and the later did not.
 */
export function appendInOrder<T extends { id: string; created_at?: string | null }>(existing: T[], incoming: T): T[] {
  if (existing.some((message) => message.id === incoming.id)) return existing;
  const next = [...existing, incoming];
  const previous = existing[existing.length - 1];
  const instant = (message: T) => (message.created_at ? Date.parse(message.created_at) : Number.NaN);
  if (previous && instant(incoming) < instant(previous)) {
    // Rows with no timestamp keep their place: NaN compares false both ways, and the
    // sort is stable.
    next.sort((a, b) => {
      const difference = instant(a) - instant(b);
      return Number.isNaN(difference) ? 0 : difference;
    });
  }
  return next;
}
