import { afterEach, describe, expect, it } from 'vitest';
import {
  readHomeShortsRailFreeze,
  resetHomeShortsRailFreeze,
  writeHomeShortsRailFreeze,
} from './homeShortsRailFreeze';

afterEach(() => {
  resetHomeShortsRailFreeze();
});

describe('homeShortsRailFreeze', () => {
  it('returns null before the first write', () => {
    expect(readHomeShortsRailFreeze(1)).toBeNull();
  });

  it('survives a remount within the same generation', () => {
    writeHomeShortsRailFreeze(10, [{ id: 'a' }, { id: 'b' }] as any);
    expect(readHomeShortsRailFreeze(10)?.map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('hides a freeze from a different generation', () => {
    writeHomeShortsRailFreeze(10, [{ id: 'a' }] as any);
    expect(readHomeShortsRailFreeze(11)).toBeNull();
  });

  it('clears on explicit refresh / adopt', () => {
    writeHomeShortsRailFreeze(10, [{ id: 'a' }] as any);
    resetHomeShortsRailFreeze(11);
    expect(readHomeShortsRailFreeze(10)).toBeNull();
    expect(readHomeShortsRailFreeze(11)).toBeNull();
  });
});
