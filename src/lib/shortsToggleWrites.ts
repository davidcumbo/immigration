/**
 * The writes behind a Short's like and save buttons, which are optimistic toggles: the new state
 * is on screen the moment the finger lifts, and the write follows.
 *
 * Each write sets the state the reader asked for (desiredState), and the writes for one Short
 * and one button go out one after another, in tap order, so a quick like → unlike can never
 * reach the server the other way round. The queue lives here, outside the card, because a card
 * far from the one being watched unmounts while the reader scrolls: a tap, a scroll away and
 * back, and a second tap still go out in order.
 *
 * Only the latest tap's failure may change the screen, and only when the server is left
 * holding something other than what that tap asked for: then the screen goes back to the
 * state before that tap, which is the state the server last confirmed. When every write
 * failed but the server already holds what the reader ended on, nothing is undone.
 */

interface ToggleQueue {
  chain: Promise<void>;
  /** Number of the latest tap. */
  seq: number;
  /** Taps queued and not yet settled; the queue is forgotten when it reaches 0. */
  pending: number;
  /** What the server holds, as far as this tab knows. */
  confirmed: boolean;
}

const queues = new Map<string, ToggleQueue>();

export interface ToggleWriteHandlers {
  /** The latest tap's write succeeded. */
  onLatestDone?: () => void;
  /** The latest tap's write failed and the server holds the state from before that tap. */
  onLatestFailed: (error: unknown) => void;
}

/**
 * Queues one tap's write. `before` is the state on screen before the tap: with nothing queued it
 * is what the server holds.
 */
export function queueToggleWrite(
  key: string,
  before: boolean,
  next: boolean,
  write: (state: boolean) => Promise<unknown>,
  handlers: ToggleWriteHandlers,
): void {
  let queue = queues.get(key);
  if (!queue) {
    queue = { chain: Promise.resolve(), seq: 0, pending: 0, confirmed: before };
    queues.set(key, queue);
  }
  const owned = queue;
  const seq = ++owned.seq;
  owned.pending += 1;
  owned.chain = owned.chain.then(async () => {
    try {
      await write(next);
      owned.confirmed = next;
      if (seq === owned.seq) handlers.onLatestDone?.();
    } catch (error) {
      if (seq === owned.seq && owned.confirmed !== next) handlers.onLatestFailed(error);
    } finally {
      owned.pending -= 1;
      if (owned.pending === 0 && queues.get(key) === owned) queues.delete(key);
    }
  });
}

/** Writes still queued for a key (0 when idle). */
export function pendingToggleWrites(key: string): number {
  return queues.get(key)?.pending ?? 0;
}
