import { describe, expect, it } from 'vitest';
import {
  MAX_RETAINED_MESSAGES,
  MESSAGE_PAGE_SIZE,
  appendRealtimeMessage,
  compareNewestFirst,
  cursorFilter,
  isOlderThanCursor,
  mergeMessagePage,
  prependOlderMessages,
  toChronological,
  type MessageCursor,
  type MessageSource,
  type OrderableMessage,
} from './messagePagination';

interface Row extends OrderableMessage {
  body?: string;
}

const row = (id: string, createdAt: string, type: MessageSource = 'direct'): Row =>
  ({ id, created_at: createdAt, type });

/** Builds `count` rows one second apart, newest first. */
function series(count: number, type: MessageSource = 'direct', prefix = 'm'): Row[] {
  return Array.from({ length: count }, (_, index) =>
    row(`${prefix}${String(count - index).padStart(4, '0')}`, new Date(Date.UTC(2026, 0, 1, 0, 0, count - index)).toISOString(), type)
  );
}

/**
 * Reference implementation of the full history in total order, used to assert
 * that walking pages reconstructs it exactly.
 */
function paginateAll(sources: Row[][], pageSize: number): Row[] {
  const walked: Row[] = [];
  let cursor: MessageCursor | null = null;
  // Bounded so a broken cursor fails the test instead of hanging it.
  for (let guard = 0; guard < 100; guard++) {
    const pageSources = sources.map((source) => {
      const eligible = cursor
        ? source.filter((candidate) => isOlderThanCursor(candidate, cursor as MessageCursor))
        : source;
      return [...eligible].sort(compareNewestFirst).slice(0, pageSize);
    });
    const page = mergeMessagePage(pageSources, pageSize);
    walked.push(...page.items);
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return walked;
}

describe('compareNewestFirst', () => {
  it('orders newest first', () => {
    const older = row('a', '2026-01-01T00:00:00.000Z');
    const newer = row('b', '2026-01-02T00:00:00.000Z');
    expect([older, newer].sort(compareNewestFirst)).toEqual([newer, older]);
  });

  it('breaks identical timestamps by id so the order is stable', () => {
    const a = row('aaa', '2026-01-01T00:00:00.000Z');
    const b = row('bbb', '2026-01-01T00:00:00.000Z');
    // Same input, two different starting orders, must sort identically.
    expect([a, b].sort(compareNewestFirst)).toEqual([b, a]);
    expect([b, a].sort(compareNewestFirst)).toEqual([b, a]);
  });

  it('is a total order across rows from different tables', () => {
    const admin = row('x', '2026-01-01T00:00:00.000Z', 'admin');
    const direct = row('y', '2026-01-01T00:00:00.000Z', 'direct');
    const forward = [admin, direct].sort(compareNewestFirst);
    const backward = [direct, admin].sort(compareNewestFirst);
    expect(forward).toEqual(backward);
  });
});

describe('mergeMessagePage', () => {
  it('bounds the page to the requested size', () => {
    const page = mergeMessagePage([series(30, 'direct'), series(30, 'admin', 'a')], 30);
    expect(page.items).toHaveLength(30);
  });

  it('returns the newest rows of the union, not of one source', () => {
    const direct = [row('d1', '2026-01-01T00:00:03.000Z'), row('d2', '2026-01-01T00:00:01.000Z')];
    const admin = [row('a1', '2026-01-01T00:00:04.000Z', 'admin'), row('a2', '2026-01-01T00:00:02.000Z', 'admin')];
    const page = mergeMessagePage([direct, admin], 3);
    expect(page.items.map((item) => item.id)).toEqual(['a1', 'd1', 'a2']);
  });

  it('de-duplicates by (source, id) but keeps colliding ids from different tables', () => {
    const shared = '2026-01-01T00:00:00.000Z';
    const direct = [row('same', shared, 'direct'), row('same', shared, 'direct')];
    const admin = [row('same', shared, 'admin')];
    const page = mergeMessagePage([direct, admin], 10);
    expect(page.items).toHaveLength(2);
    expect(page.items.map((item) => item.type).sort()).toEqual(['admin', 'direct']);
  });

  it('reports no more history when both sources are short', () => {
    const page = mergeMessagePage([series(3), series(2, 'admin', 'a')], 30);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('reports more history when a source filled its limit', () => {
    const page = mergeMessagePage([series(30), []], 30);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).not.toBeNull();
  });

  it('handles a conversation with no messages at all', () => {
    const page = mergeMessagePage([[], []], 30);
    expect(page.items).toEqual([]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });
});

describe('cursor walk', () => {
  it('reconstructs the full history with no gaps and no duplicates', () => {
    const direct = series(97, 'direct', 'd');
    const admin = series(64, 'admin', 'a');

    const walked = paginateAll([direct, admin], MESSAGE_PAGE_SIZE);
    const expected = [...direct, ...admin].sort(compareNewestFirst);

    expect(walked).toHaveLength(expected.length);
    expect(walked.map((item) => `${item.type}:${item.id}`))
      .toEqual(expected.map((item) => `${item.type}:${item.id}`));

    const identities = new Set(walked.map((item) => `${item.type}:${item.id}`));
    expect(identities.size).toBe(walked.length);
  });

  it('survives a block of rows sharing one timestamp across the page boundary', () => {
    // The classic cursor bug: 40 rows on the same timestamp straddling a
    // 30-row page edge. Without the id tiebreak this loses or repeats rows.
    const stamp = '2026-01-01T00:00:00.000Z';
    const clustered = Array.from({ length: 40 }, (_, index) =>
      row(`c${String(index).padStart(3, '0')}`, stamp)
    );
    const walked = paginateAll([clustered, []], MESSAGE_PAGE_SIZE);
    expect(walked).toHaveLength(40);
    expect(new Set(walked.map((item) => item.id)).size).toBe(40);
  });

  it('bounds a 5,000-message conversation to one page on open', () => {
    const huge = series(5000, 'direct', 'd');
    const firstPage = mergeMessagePage(
      [huge.slice(0, MESSAGE_PAGE_SIZE), []],
      MESSAGE_PAGE_SIZE
    );
    expect(firstPage.items).toHaveLength(MESSAGE_PAGE_SIZE);
    expect(firstPage.hasMore).toBe(true);
  });
});

describe('isOlderThanCursor', () => {
  it('excludes the cursor row itself', () => {
    const cursor: MessageCursor = { createdAt: '2026-01-01T00:00:00.000Z', id: 'm5' };
    expect(isOlderThanCursor(row('m5', cursor.createdAt), cursor)).toBe(false);
  });

  it('includes an older row sharing the cursor timestamp', () => {
    const cursor: MessageCursor = { createdAt: '2026-01-01T00:00:00.000Z', id: 'm5' };
    expect(isOlderThanCursor(row('m4', cursor.createdAt), cursor)).toBe(true);
  });

  it('excludes a newer row sharing the cursor timestamp', () => {
    const cursor: MessageCursor = { createdAt: '2026-01-01T00:00:00.000Z', id: 'm5' };
    expect(isOlderThanCursor(row('m6', cursor.createdAt), cursor)).toBe(false);
  });
});

describe('cursorFilter', () => {
  it('expresses strictly-older as a PostgREST or() clause', () => {
    expect(cursorFilter({ createdAt: '2026-01-01T00:00:00.000Z', id: 'abc' }))
      .toBe('created_at.lt.2026-01-01T00:00:00.000Z,and(created_at.eq.2026-01-01T00:00:00.000Z,id.lt.abc)');
  });
});

describe('appendRealtimeMessage', () => {
  it('appends a new message in chronological position', () => {
    const list = toChronological(series(3));
    const incoming = row('m9999', '2026-01-01T00:01:00.000Z');
    const next = appendRealtimeMessage(list, incoming);
    expect(next[next.length - 1].id).toBe('m9999');
  });

  it('returns the same reference for a duplicate, so React does not re-render', () => {
    const list = toChronological(series(3));
    const duplicate = { ...list[0] };
    expect(appendRealtimeMessage(list, duplicate)).toBe(list);
  });

  it('treats the same id from a different table as a distinct message', () => {
    const list: Row[] = [row('shared', '2026-01-01T00:00:00.000Z', 'direct')];
    const next = appendRealtimeMessage(list, row('shared', '2026-01-01T00:00:01.000Z', 'admin'));
    expect(next).toHaveLength(2);
  });

  it('places a late-arriving out-of-order message correctly', () => {
    const list = toChronological([
      row('a', '2026-01-01T00:00:01.000Z'),
      row('c', '2026-01-01T00:00:03.000Z'),
    ]);
    const next = appendRealtimeMessage(list, row('b', '2026-01-01T00:00:02.000Z'));
    expect(next.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('trims from the oldest end past the retention ceiling', () => {
    const list = toChronological(series(MAX_RETAINED_MESSAGES, 'direct', 'd'));
    const next = appendRealtimeMessage(list, row('newest', '2027-01-01T00:00:00.000Z'));
    expect(next).toHaveLength(MAX_RETAINED_MESSAGES);
    expect(next[next.length - 1].id).toBe('newest');
  });
});

describe('prependOlderMessages', () => {
  it('puts older messages before the existing ones', () => {
    const existing = toChronological([row('new', '2026-01-01T00:00:09.000Z')]);
    const older = [row('old', '2026-01-01T00:00:01.000Z')];
    expect(prependOlderMessages(existing, older).map((item) => item.id)).toEqual(['old', 'new']);
  });

  it('drops rows already on screen, so a racing realtime insert cannot duplicate', () => {
    const shared = row('dup', '2026-01-01T00:00:05.000Z');
    const existing = toChronological([shared, row('new', '2026-01-01T00:00:09.000Z')]);
    const next = prependOlderMessages(existing, [{ ...shared }, row('old', '2026-01-01T00:00:01.000Z')]);
    expect(next.map((item) => item.id)).toEqual(['old', 'dup', 'new']);
  });

  it('returns the same reference when the older page adds nothing', () => {
    const existing = toChronological(series(3));
    expect(prependOlderMessages(existing, [{ ...existing[0] }])).toBe(existing);
  });
});
