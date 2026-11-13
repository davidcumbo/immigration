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

  it('shows the three switches, all off until the member turns one on', async () => {
    await act(async () => { root.render(React.createElement(DataUsageSettings)); });
    expect(host.textContent).toContain('dataUsageLess');
    expect(host.textContent).toContain('dataUsageHigh');
    expect(host.textContent).toContain('dataUsageHdr');
    const switches = [...host.querySelectorAll('button[role="switch"]')];
    expect(switches).toHaveLength(3);
    expect(switches.every((node) => node.getAttribute('aria-checked') === 'false')).toBe(true);
    await act(async () => { switches[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(localStorage.getItem('himmih-data-saver')).toBe('true');
    expect(switches[0].getAttribute('aria-checked')).toBe('true');
  });
});
