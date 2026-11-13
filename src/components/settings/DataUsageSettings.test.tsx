// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

import { DataUsageSettings } from './DataUsageSettings';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('content quality screen', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('starts with automatic management on, and the member can turn it off', async () => {
    await act(async () => { root.render(React.createElement(DataUsageSettings)); });
    expect(host.textContent).toContain('dataUsageAuto');
    expect(host.textContent).toContain('dataUsageLess');
    const switches = [...host.querySelectorAll('button[role="switch"]')];
    expect(switches).toHaveLength(4);
    expect(switches[0].getAttribute('aria-checked')).toBe('true');
    expect(switches[1].hasAttribute('disabled')).toBe(true);
    await act(async () => { switches[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-data-auto')).toBe('false');
    expect(switches[0].getAttribute('aria-checked')).toBe('false');
    expect(switches[1].hasAttribute('disabled')).toBe(false);
    await act(async () => { switches[1].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-data-saver')).toBe('true');
  });
});
