import { describe, expect, it } from 'vitest';
import { ConversationCursor, GAP_TOLERANCE_MS, GapWatch, SequenceLedger } from './sequence';

describe('ConversationCursor', () => {
  it('advances contiguously, absorbs duplicates, and fills holes when the missing number arrives', () => {
    const cursor = new ConversationCursor();
    expect(cursor.accept(1)).toEqual({ duplicate: false });
    expect(cursor.accept(1)).toEqual({ duplicate: true });
    expect(cursor.accept(3)).toEqual({ duplicate: false, holeAfter: 1 }); // 2 missing
    expect(cursor.missing()).toEqual([2]);
    expect(cursor.accept(3)).toEqual({ duplicate: true }); // seen ahead already
    expect(cursor.accept(2)).toEqual({ duplicate: false }); // the hole closes: position jumps to 3
    expect(cursor.last).toBe(3);
    expect(cursor.missing()).toEqual([]);
    expect(cursor.accept(0)).toEqual({ duplicate: true });
  });

  it('a head the shard reports opens a hole; a repair that read up to a sequence moves the position', () => {
    const cursor = new ConversationCursor(5);
    expect(cursor.headIs(9)).toBe(true);
    expect(cursor.missing()).toEqual([6, 7, 8]);
    expect(cursor.headIs(9)).toBe(false);
    expect(cursor.headIs(4)).toBe(false);
    cursor.caughtUpTo(9);
    expect(cursor.last).toBe(9);
    expect(cursor.missing()).toEqual([]);
    cursor.accept(11);
    cursor.caughtUpTo(10);
    expect(cursor.last).toBe(11); // 10 read, 11 was already ahead
  });
});

describe('SequenceLedger and GapWatch', () => {
  it('reports the position per conversation for hello and seeds from what a page already holds', () => {
    const ledger = new SequenceLedger();
    ledger.seed('group:a', 7);
    ledger.seed('group:a', 100); // first seed wins
    ledger.cursor('pair:x:y').accept(1);
    ledger.cursor('group:empty');
    expect(ledger.since()).toEqual({ 'group:a': 7, 'pair:x:y': 1 });
  });

  it('declares a gap only after the tolerance', () => {
    const watch = new GapWatch();
    watch.note('group:a', 1_000);
    watch.note('group:a', 2_500); // first sighting counts
    expect(watch.due(1_000 + GAP_TOLERANCE_MS - 1)).toEqual([]);
    expect(watch.due(1_000 + GAP_TOLERANCE_MS)).toEqual(['group:a']);
    watch.clear('group:a');
    expect(watch.size).toBe(0);
  });
});
