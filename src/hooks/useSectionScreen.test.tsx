// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSection, useSectionScreen } from './useSectionScreen';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SCREENS = ['plans', 'plan', 'usage'] as const;

describe('parseSection', () => {
  it('names the screen ?section= holds, and no screen for anything else', () => {
    expect(parseSection('plans', SCREENS)).toBe('plans');
    expect(parseSection(null, SCREENS)).toBeNull();
    expect(parseSection('nope', SCREENS)).toBeNull();
    expect(parseSection('', SCREENS)).toBeNull();
  });

  it('does not let an inherited property pass for a screen or an alias', () => {
    expect(parseSection('constructor', SCREENS)).toBeNull();
    expect(parseSection('__proto__', SCREENS, { old: 'plans' })).toBeNull();
    expect(parseSection('toString', SCREENS, {})).toBeNull();
  });

  it('maps an older value onto the screen that replaced it', () => {
    expect(parseSection('preferences', SCREENS, { preferences: 'plans' })).toBe('plans');
    expect(parseSection('plans', SCREENS, { preferences: 'plans' })).toBe('plans');
  });
});

describe('useSectionScreen', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let seen: { screen: (typeof SCREENS)[number] | null; open: (next: (typeof SCREENS)[number] | null, params?: Record<string, string>) => void; search: string };

  const Probe = () => {
    const [screen, open] = useSectionScreen(SCREENS);
    seen = { screen, open, search: useLocation().search };
    return null;
  };
  const mount = async (entry: string) => {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={[entry]}><Probe /></MemoryRouter>);
    });
  };

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    window.scrollTo = vi.fn();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('opens on the list when the address names no screen, and on the screen it names', async () => {
    await mount('/credits');
    expect(seen.screen).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await mount('/credits?section=usage');
    expect(seen.screen).toBe('usage');
  });

  it('opens a screen with its parameters, and goes back to the bare list', async () => {
    await mount('/credits');
    await act(async () => { seen.open('plan', { plan: 'p2' }); });
    expect(seen.screen).toBe('plan');
    expect(new URLSearchParams(seen.search).get('plan')).toBe('p2');
    await act(async () => { seen.open(null); });
    expect(seen.screen).toBeNull();
    expect(seen.search).toBe('');
  });

  it('starts every screen it opens or leaves at the top, but not the first render', async () => {
    await mount('/credits?section=plans');
    expect(window.scrollTo).not.toHaveBeenCalled();
    await act(async () => { seen.open('usage'); });
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    await act(async () => { seen.open(null); });
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
  });
});
