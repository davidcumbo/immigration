import { describe, expect, it } from 'vitest';
import { canCreateEvent, canMonetizeEvents, isEventLocationLocked } from './eventPermissions';

describe('eventPermissions', () => {
  it('lets any signed-in member create events', () => {
    expect(canCreateEvent(null)).toBe(false);
    expect(canCreateEvent({ id: 'u1', role: 'user', platform_role: 'member' })).toBe(true);
    expect(canCreateEvent({ id: 'u2', role: 'admin', platform_role: 'member' })).toBe(true);
    expect(canCreateEvent({ id: 'u3', role: 'user', platform_role: 'leader' })).toBe(true);
  });

  it('limits monetization to admins and community leaders', () => {
    expect(canMonetizeEvents({ id: 'u1', role: 'user', platform_role: 'member' })).toBe(false);
    expect(canMonetizeEvents({ id: 'u2', role: 'admin', platform_role: 'member' })).toBe(true);
    expect(canMonetizeEvents({ id: 'u3', role: 'user', platform_role: 'leader' })).toBe(true);
    expect(canMonetizeEvents({ id: 'u4', role: 'user', platform_role: 'coordinator' })).toBe(true);
  });

  it('locks location only for scoped community leaders', () => {
    expect(isEventLocationLocked({ id: 'u1', role: 'user', platform_role: 'member' })).toBe(false);
    expect(isEventLocationLocked({ id: 'u2', role: 'admin', platform_role: 'member' })).toBe(false);
    expect(isEventLocationLocked({ id: 'u3', role: 'user', platform_role: 'leader' })).toBe(true);
    expect(isEventLocationLocked({ id: 'u4', role: 'user', platform_role: 'coordinator' })).toBe(true);
  });
});