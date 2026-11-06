// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSection, useSectionScreen } from '../hooks/useSectionScreen';
import { GROUP_SCREENS, GROUP_SECTIONS, visibleGroupScreen, type GroupScreen } from './groupScreens';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('the screens of a group page', () => {
  it('names the screen ?section= holds, and no screen for anything else', () => {
    expect(parseSection('info', GROUP_SECTIONS)).toBe('info');
    expect(parseSection('members', GROUP_SECTIONS)).toBe('members');
    expect(parseSection('rules', GROUP_SECTIONS)).toBe('rules');
    expect(parseSection(null, GROUP_SECTIONS)).toBeNull();
    expect(parseSection('settings', GROUP_SECTIONS)).toBeNull();
    expect(parseSection('constructor', GROUP_SECTIONS)).toBeNull();
  });

  it('gives every screen a title the page can translate', () => {
    expect(Object.keys(GROUP_SCREENS)).toEqual([...GROUP_SECTIONS]);
    for (const screen of GROUP_SECTIONS) expect(GROUP_SCREENS[screen].labelKey).toMatch(/^[a-z][A-Za-z]+$/);
  });

  it('shows the member list only to whoever manages the group, and the information to everyone else', () => {
    expect(visibleGroupScreen('members', true)).toBe('members');
    expect(visibleGroupScreen('members', false)).toBe('info');
    expect(visibleGroupScreen('info', false)).toBe('info');
    expect(visibleGroupScreen('rules', false)).toBe('rules');
    expect(visibleGroupScreen(null, false)).toBeNull();
  });
});

describe('opening a group screen, as the page does', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let seen: { screen: GroupScreen | null; open: (next: GroupScreen | null) => void; search: string };

  const Probe = () => {
    const [screen, open] = useSectionScreen(GROUP_SECTIONS);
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

  it('opens on the group when the address names no screen', async () => {
    await mount('/chat-group/g1');
    expect(seen.screen).toBeNull();
  });

  it('opens on the screen a deep link names', async () => {
    await mount('/chat-group/g1?section=rules');
    expect(seen.screen).toBe('rules');
  });

  it('ignores a section the page does not have', async () => {
    await mount('/chat-group/g1?section=nope');
    expect(seen.screen).toBeNull();
  });

  it('opens a screen at the top, and Back returns to the group', async () => {
    await mount('/chat-group/g1');
    await act(async () => seen.open('info'));
    expect(seen.screen).toBe('info');
    expect(seen.search).toBe('?section=info');
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    await act(async () => seen.open(null));
    expect(seen.screen).toBeNull();
    expect(seen.search).toBe('');
  });
});
