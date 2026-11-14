import { describe, expect, it } from 'vitest';
import { nearestTransportHub } from './transportProximity';

describe('nearestTransportHub', () => {
  it('finds Lisbon airport when the avatar is next to it', () => {
    const hub = nearestTransportHub(38.7742, -9.1342);
    expect(hub?.id).toBe('lis-airport');
  });

  it('returns null when far from every hub', () => {
    expect(nearestTransportHub(0, 0)).toBeNull();
  });
});
