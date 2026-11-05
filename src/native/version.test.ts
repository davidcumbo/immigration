import { describe, expect, it } from 'vitest';
import { compareVersions, isAppVersionAnswer, updateRequiredFor } from './version';

describe('compareVersions', () => {
  it('compares numerically, segment by segment', () => {
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.2.0', '1.10.0')).toBe(-1);
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
    expect(compareVersions('1.0.1', '1.0')).toBe(1);
  });
});

describe('isAppVersionAnswer', () => {
  it('accepts the Worker\'s shape and nothing looser', () => {
    expect(isAppVersionAnswer({ v: 1, minVersion: '1.0.0', store: { ios: null, android: null } })).toBe(true);
    expect(isAppVersionAnswer({ v: 1, minVersion: '1.2', store: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=x' } })).toBe(true);
    expect(isAppVersionAnswer({ v: 2, minVersion: '1.0.0', store: { ios: null, android: null } })).toBe(false);
    expect(isAppVersionAnswer({ v: 1, minVersion: 'latest', store: { ios: null, android: null } })).toBe(false);
    expect(isAppVersionAnswer({ v: 1, minVersion: '1.0.0', store: { ios: 'http://x', android: null } })).toBe(false);
    expect(isAppVersionAnswer({ v: 1, minVersion: '1.0.0' })).toBe(false);
    expect(isAppVersionAnswer(null)).toBe(false);
  });
});

describe('updateRequiredFor', () => {
  const answer = { v: 1, minVersion: '1.3.0', store: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=x' } };

  it('requires an update only below the minimum, with the platform\'s store', () => {
    expect(updateRequiredFor('1.3.0', answer, 'ios')).toBeNull();
    expect(updateRequiredFor('1.4.0', answer, 'android')).toBeNull();
    expect(updateRequiredFor('1.2.9', answer, 'ios')).toEqual({ minVersion: '1.3.0', storeUrl: 'https://apps.apple.com/app/id1' });
    expect(updateRequiredFor('1.2.9', answer, 'android')).toEqual({ minVersion: '1.3.0', storeUrl: 'https://play.google.com/store/apps/details?id=x' });
  });

  it('never locks out on a malformed answer or an unreadable own version', () => {
    expect(updateRequiredFor('1.0.0', { v: 1, minVersion: 'x', store: {} }, 'ios')).toBeNull();
    expect(updateRequiredFor('dev', answer, 'ios')).toBeNull();
  });
});
