import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ROUTE_STATE_MAX_ENTRIES,
  ROUTE_STATE_TTL_MS,
  __testing,
  clearRouteState,
  getRouteScroll,
  getRouteUiState,
  normalizeRouteStatePath,
  setRouteScroll,
  setRouteUiState,
  toSafeRouteValue,
} from './routeState';

describe('routeState', () => {
  beforeEach(() => {
    clearRouteState();
    vi.useRealTimers();
  });

  it('accepts internal paths and rejects redirect-shaped paths', () => {
    expect(normalizeRouteStatePath('/profile/abc?tab=posts')).toBe('/profile/abc?tab=posts');
    expect(normalizeRouteStatePath('//evil.example/path')).toBeNull();
    expect(normalizeRouteStatePath('https://evil.example')).toBeNull();
    expect(normalizeRouteStatePath('javascript:alert(1)')).toBeNull();
  });

  it('isolates state by account', () => {
    setRouteUiState('account-a', '/messages', 'selected', 'conversation-a');
    expect(getRouteUiState('account-a', '/messages', 'selected')).toBe('conversation-a');
    expect(getRouteUiState('account-b', '/messages', 'selected')).toBeUndefined();
  });

  it('stores scroll without accepting malformed coordinates', () => {
    setRouteScroll('user', '/', 12, 345);
    setRouteScroll('user', '/', Number.NaN, 900);
    expect(getRouteScroll('user', '/')).toEqual({ x: 12, y: 345 });
  });

  it('rejects prototypes, dangerous keys and non-JSON values', () => {
    expect(toSafeRouteValue(new Date())).toBeUndefined();
    const malicious = Object.create(null);
    malicious.__proto__ = { admin: true };
    expect(toSafeRouteValue(malicious)).toBeUndefined();
    expect(setRouteUiState('user', '/', 'bad field', 'x')).toBe(false);
    expect(setRouteUiState('user', '/', 'callback', () => null)).toBe(false);
  });

  it('expires old entries', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-30T00:00:00Z'));
    setRouteUiState('user', '/', 'tab', 'text');
    vi.advanceTimersByTime(ROUTE_STATE_TTL_MS + 1);
    expect(getRouteUiState('user', '/', 'tab')).toBeUndefined();
  });

  it('evicts least-recently-used entries at the bound', () => {
    for (let index = 0; index < ROUTE_STATE_MAX_ENTRIES + 1; index++) {
      setRouteUiState('user', '/route-' + index, 'tab', index);
    }
    expect(__testing.size()).toBe(ROUTE_STATE_MAX_ENTRIES);
    expect(getRouteUiState('user', '/route-0', 'tab')).toBeUndefined();
    expect(getRouteUiState('user', '/route-' + ROUTE_STATE_MAX_ENTRIES, 'tab')).toBe(ROUTE_STATE_MAX_ENTRIES);
  });

  it('clears everything for logout/account switch', () => {
    setRouteUiState('account-a', '/profile', 'tab', 'posts');
    setRouteUiState('account-b', '/profile', 'tab', 'about');
    clearRouteState();
    expect(__testing.size()).toBe(0);
  });
});
