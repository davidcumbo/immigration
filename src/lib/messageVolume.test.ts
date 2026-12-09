import { describe, expect, it } from 'vitest';
import {
  MESSAGE_PAGE_SIZE,
  compareNewestFirst,
  isOlderThanCursor,
  mergeMessagePage,
  type MessageCursor,
  type MessageSource,
  type OrderableMessage,
} from './messagePagination';

/**
 * Volume validation for the pagination fix.
 *
 * Simulates the database: `fetchPage` applies exactly the filter, ordering and
 * limit that fetchMessagePage issues, so "rows returned" here is the number of
 * rows the query would actually transfer.
 */
function makeConversation(total: number, type: MessageSource = 'direct'): OrderableMessage[] {
  return Array.from({ length: total }, (_, i) => ({
    id: `m${String(i).padStart(6, '0')}`,
    created_at: new Date(Date.UTC(2020, 0, 1) + i * 60_000).toISOString(),
    type,
  }));
}

function fetchPage(rows: OrderableMessage[], cursor: MessageCursor | null) {
  const eligible = cursor ? rows.filter((r) => isOlderThanCursor(r, cursor)) : rows;
  return [...eligible].sort(compareNewestFirst).slice(0, MESSAGE_PAGE_SIZE);
}

describe.each([30, 300, 3000, 5000])('conversation with %i messages', (total) => {
  const rows = makeConversation(total);

  it('transfers at most one page on open', () => {
    const returned = fetchPage(rows, null);
    expect(returned.length).toBeLessThanOrEqual(MESSAGE_PAGE_SIZE);

    const page = mergeMessagePage([returned, []], MESSAGE_PAGE_SIZE);
    expect(page.items.length).toBeLessThanOrEqual(MESSAGE_PAGE_SIZE);
    expect(page.items.length).toBe(Math.min(total, MESSAGE_PAGE_SIZE));
  });

  it('shows the NEWEST messages, not the oldest', () => {
    const page = mergeMessagePage([fetchPage(rows, null), []], MESSAGE_PAGE_SIZE);
    const newest = [...rows].sort(compareNewestFirst)[0];
    expect(page.items[0].id).toBe(newest.id);
  });

  it('walks the whole history without loss or duplication', () => {
    const seen: string[] = [];
    let cursor: MessageCursor | null = null;
    let guard = 0;
    do {
      const page = mergeMessagePage([fetchPage(rows, cursor), []], MESSAGE_PAGE_SIZE);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
      guard++;
    } while (cursor && guard < 1000);

    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });
});

describe('bounded transfer is independent of conversation age', () => {
  it('opens a 5,000-message conversation with the same cost as a 30-message one', () => {
    const small = mergeMessagePage([fetchPage(makeConversation(30), null), []], MESSAGE_PAGE_SIZE);
    const huge = mergeMessagePage([fetchPage(makeConversation(5000), null), []], MESSAGE_PAGE_SIZE);
    expect(small.items.length).toBe(MESSAGE_PAGE_SIZE);
    expect(huge.items.length).toBe(MESSAGE_PAGE_SIZE);
  });
});
