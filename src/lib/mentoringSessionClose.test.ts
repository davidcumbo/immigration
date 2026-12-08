import { describe, expect, it } from 'vitest';
import { bookingFixture } from '../components/booking/bookingFixture';
import { sessionCloseNeedsHousekeeping, sessionClosePromptForCustomer } from './mentoringSessionClose';

describe('sessionClosePromptForCustomer', () => {
  const ended = '2020-01-01T10:00:00.000Z';

  it('asks confirm when approved with completion due after the window', () => {
    const item = bookingFixture({
      mode: 'video',
      status: 'approved',
      endsAt: ended,
      completionDueAt: '2020-01-02T10:00:00.000Z',
    });
    expect(sessionClosePromptForCustomer(item, Date.parse('2020-01-02T00:00:00.000Z'))).toEqual({ presenceOk: true });
  });

  it('asks no-show when specialist_no_show', () => {
    const item = bookingFixture({
      mode: 'video',
      status: 'not_completed',
      notCompletedReason: 'specialist_no_show',
      endsAt: ended,
    });
    expect(sessionClosePromptForCustomer(item)).toEqual({ presenceOk: false });
  });

  it('ignores specialist view and standard bookings', () => {
    expect(sessionClosePromptForCustomer(bookingFixture({ viewerRole: 'specialist', mode: 'video' }))).toBeNull();
    expect(sessionClosePromptForCustomer(bookingFixture({ mode: 'standard' }))).toBeNull();
  });
});

describe('sessionCloseNeedsHousekeeping', () => {
  it('runs close_after_session when paid video ended without completion due', () => {
    const item = bookingFixture({
      mode: 'video',
      status: 'approved',
      price: 5000,
      endsAt: '2020-01-01T10:00:00.000Z',
      completionDueAt: null,
    });
    expect(sessionCloseNeedsHousekeeping(item, Date.parse('2020-01-02T00:00:00.000Z'))).toBe(true);
  });
});