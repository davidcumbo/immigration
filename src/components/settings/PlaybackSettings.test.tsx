// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const playAppAlert = vi.fn();
vi.mock('../../lib/appSounds', () => ({ playAppAlert: () => playAppAlert() }));
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

import { PlaybackSettings } from './PlaybackSettings';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('sound and screen', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    localStorage.clear();
    playAppAlert.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('starts with the three sounds on and hands-free advance off', async () => {
    await act(async () => { root.render(React.createElement(PlaybackSettings)); });
    expect(host.textContent).toContain('playbackSounds');
    expect(host.textContent).toContain('playbackShortsSound');
    expect(host.textContent).toContain('playbackStoriesSound');
    expect(host.textContent).toContain('playbackAdvanceSection');
    expect(host.textContent).toContain('playbackAdvanceDesc');
    const switches = [...host.querySelectorAll('button[role="switch"]')];
    expect(switches.map((node) => node.getAttribute('aria-checked'))).toEqual(['true', 'true', 'true', 'false']);
    await act(async () => { switches[3].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-shorts-advance')).toBe('true');
    expect(switches[3].getAttribute('aria-checked')).toBe('true');
    await act(async () => { switches[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-app-sounds')).toBe('false');
    expect(playAppAlert).not.toHaveBeenCalled();
    await act(async () => { switches[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-app-sounds')).toBeNull();
    expect(playAppAlert).toHaveBeenCalledTimes(1);
    await act(async () => { switches[1].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { switches[2].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-shorts-sound')).toBe('false');
    expect(localStorage.getItem('himmih-stories-sound')).toBe('false');
  });
});
