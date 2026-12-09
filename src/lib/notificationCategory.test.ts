import { describe, expect, it } from 'vitest';
import { notificationCategory } from './notificationCategory';

describe('notificationCategory', () => {
  it('matches the database coarse mapping', () => {
    expect(notificationCategory('booking_request')).toBe('bookings');
    expect(notificationCategory('journey_docs')).toBe('journey');
    expect(notificationCategory('post_like')).toBe('community');
    expect(notificationCategory('people_suggestion')).toBe('community');
    expect(notificationCategory('dating_solo_match')).toBe('community');
    expect(notificationCategory('short_like')).toBe('community');
    expect(notificationCategory('business_invitation')).toBe('business');
    expect(notificationCategory('payment_card_approved')).toBe('other');
    expect(notificationCategory('')).toBe('other');
  });
});
