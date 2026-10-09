/**
 * Sequence bookkeeping for one socket: what the client has seen per conversation, and when a
 * jump in the numbers is a GAP worth repairing rather than normal delivery reordering.
 *
 * The database assigns sequences in commit order (migration 20261007200000), but the Worker
 * publishes after the response and a retried publish can arrive late, so two frames may
 * cross on the wire. A jump is therefore not declared a gap at once: it is noted, and only if
 * the missing numbers have not arrived after GAP_TOLERANCE_MS does the transport ask the
 * shard (`sync`) and, failing that, read the range from /api/realtime/history. A room of
 * fifty thousand tabs declaring a gap on every reorder is the storm this exists to prevent.
 *
 * Pure: no timers here; the transport owns the clock.
 */

export const GAP_TOLERANCE_MS = 2_000;

export interface AcceptResult {
  /** Already seen: the same frame delivered twice (a retry, dual delivery, the sender's echo). */
  duplicate: boolean;
  /** The contiguous position before this frame, when the frame is ahead of it (a hole opened or persists). */
  holeAfter?: number;
}

/** One conversation's contiguous position plus the numbers seen ahead of it. */
export class ConversationCursor {
  last: number;
  private readonly ahead = new Set<number>();

  constructor(last = 0) {
    this.last = last;
  }

  accept(seq: number): AcceptResult {
    if (!Number.isInteger(seq) || seq < 1) return { duplicate: true };
    if (seq <= this.last || this.ahead.has(seq)) return { duplicate: true };
    if (seq === this.last + 1) {
      this.last = seq;
      while (this.ahead.delete(this.last + 1)) this.last += 1;
      return { duplicate: false, ...(this.ahead.size > 0 ? { holeAfter: this.last } : {}) };
    }
    this.ahead.add(seq);
    return { duplicate: false, holeAfter: this.last };
  }

  /** The numbers missing between the contiguous position and what was seen ahead. */
  missing(): number[] {
    if (this.ahead.size === 0) return [];
    const top = Math.max(...this.ahead);
    const holes: number[] = [];
    for (let seq = this.last + 1; seq < top; seq += 1) if (!this.ahead.has(seq)) holes.push(seq);
    return holes;
  }

  /** The shard says the head is here: anything between the position and the head is missing. */
  headIs(seq: number): boolean {
    return Number.isInteger(seq) && seq > this.last && !this.ahead.has(seq) ? (this.ahead.add(seq), true) : false;
  }

  /** A repair that read everything up to `seq`: the position jumps there. */
  caughtUpTo(seq: number): void {
    if (seq > this.last) {
      this.last = seq;
      for (const ahead of Array.from(this.ahead)) if (ahead <= this.last) this.ahead.delete(ahead);
      while (this.ahead.delete(this.last + 1)) this.last += 1;
    }
  }
}

/** The cursors of every conversation one socket follows, keyed by conversation. */
export class SequenceLedger {
  private readonly cursors = new Map<string, ConversationCursor>();

  cursor(conv: string): ConversationCursor {
    let cursor = this.cursors.get(conv);
    if (!cursor) {
      cursor = new ConversationCursor();
      this.cursors.set(conv, cursor);
    }
    return cursor;
  }

  /** What `hello` sends: the contiguous position per conversation. */
  since(): Record<string, number> {
    const since: Record<string, number> = {};
    for (const [conv, cursor] of this.cursors) if (cursor.last > 0) since[conv] = cursor.last;
    return since;
  }

  /** Seeds a conversation from what the page already holds (its newest known sequence). */
  seed(conv: string, last: number): void {
    if (Number.isInteger(last) && last > 0 && !this.cursors.has(conv)) this.cursors.set(conv, new ConversationCursor(last));
  }
}

/**
 * Pending gaps with their first-seen time: a gap is reported only after the tolerance.
 * Returns the conversations whose holes are old enough to repair.
 */
export class GapWatch {
  private readonly firstSeen = new Map<string, number>();

  note(conv: string, now: number): void {
    if (!this.firstSeen.has(conv)) this.firstSeen.set(conv, now);
  }

  clear(conv: string): void {
    this.firstSeen.delete(conv);
  }

  due(now: number, toleranceMs = GAP_TOLERANCE_MS): string[] {
    const due: string[] = [];
    for (const [conv, at] of this.firstSeen) if (now - at >= toleranceMs) due.push(conv);
    return due;
  }

  get size(): number {
    return this.firstSeen.size;
  }
}
