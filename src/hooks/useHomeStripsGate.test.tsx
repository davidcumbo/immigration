// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HOME_PAGE_TIMEOUT_MS,
  beginHomeFirstPage,
  homeFirstPageSent,
  resetHomeAggregator,
  settleHomeFirstPage,
} from '../lib/homeAggregatorClient';
import { HOME_STRIPS_WAIT_MS } from '../lib/homeStrips';
import { useHomeStripsGate, type HomeStripsGate } from './useHomeStripsGate';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let seen: HomeStripsGate[] = [];
function Strip() {
  seen.push(useHomeStripsGate());
  return null;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
function mount() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Strip />));
}
const now = () => seen[seen.length - 1];
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  resetHomeAggregator();
  seen = [];
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  resetHomeAggregator();
  vi.useRealTimers();
});

describe('useHomeStripsGate', () => {
  it('holds a strip for the feed\'s answer, and releases it at the deadline with no answer', () => {
    mount();
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    act(() => { beginHomeFirstPage(); });
    advance(HOME_STRIPS_WAIT_MS - 1);
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    advance(1);
    expect(now()).toEqual({ mayFetch: true, waiting: false });
  });

  it('never releases it once the aggregator served the strips, deadline or not', () => {
    mount();
    act(() => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    expect(now()).toEqual({ mayFetch: false, waiting: false });
    advance(HOME_STRIPS_WAIT_MS * 3);
    expect(seen.every((gate) => !gate.mayFetch)).toBe(true);
  });

  it.each(['off', 'unavailable', 'skipped'] as const)('releases it at once on "%s"', (phase) => {
    mount();
    let epoch = 0;
    act(() => { epoch = beginHomeFirstPage(); });
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    act(() => { settleHomeFirstPage(epoch, phase); });
    expect(now()).toEqual({ mayFetch: true, waiting: false });
  });

  it('a later first page (a refresh) is waited for again, on its own deadline', () => {
    mount();
    advance(HOME_STRIPS_WAIT_MS);
    expect(now().mayFetch).toBe(true);
    act(() => { beginHomeFirstPage(); });
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    advance(HOME_STRIPS_WAIT_MS);
    expect(now().mayFetch).toBe(true);
  });

  it('holds for a page the aggregator is known to serve past its own deadline, until the page is settled', () => {
    mount();
    act(() => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    let refresh = 0;
    act(() => { refresh = beginHomeFirstPage(); });
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    advance(HOME_STRIPS_WAIT_MS * 4);
    expect(seen.every((gate) => !gate.mayFetch)).toBe(true);
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    // Failed (or timed out: fetchHomePage settles it "unavailable"): now it asks.
    act(() => { settleHomeFirstPage(refresh, 'unavailable'); });
    expect(now()).toEqual({ mayFetch: true, waiting: false });
  });

  it('never holds longer than a page may take: whatever keeps the page pending, it asks at HOME_PAGE_TIMEOUT_MS', () => {
    mount();
    act(() => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    act(() => { beginHomeFirstPage(); }); // and nothing ever settles it
    advance(HOME_PAGE_TIMEOUT_MS - 1);
    expect(now()).toEqual({ mayFetch: false, waiting: true });
    advance(1);
    expect(now()).toEqual({ mayFetch: true, waiting: false });
  });

  it('counts the hold from when the page\'s request leaves, as the request\'s own timeout does — not from when the page began', () => {
    mount();
    act(() => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    let page = 0;
    act(() => { page = beginHomeFirstPage(); });
    // The feed's own requests come first (a feed session that turned out not to open), 3 s.
    advance(3000);
    act(() => { homeFirstPageSent(page); });
    advance(HOME_PAGE_TIMEOUT_MS - 1);
    expect(seen.every((gate) => !gate.mayFetch)).toBe(true);
    advance(1);
    expect(now()).toEqual({ mayFetch: true, waiting: false });
  });

  it('a request sent for a page a newer one replaced moves nothing', () => {
    mount();
    act(() => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    let older = 0;
    act(() => { older = beginHomeFirstPage(); });
    act(() => { beginHomeFirstPage(); });
    advance(3000);
    act(() => { homeFirstPageSent(older); });
    advance(HOME_PAGE_TIMEOUT_MS - 3000);
    expect(now()).toEqual({ mayFetch: true, waiting: false });
  });
});
