// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { AnalyticsSection } from './AnalyticsSection';

let host: HTMLDivElement;
let root: Root;

describe("the specialist's analytics deep link", () => {
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });

  it('points at the home panel and does not redraw the moved cards', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root.render(createElement(MemoryRouter, null, createElement(AnalyticsSection)));
    });
    expect(host.textContent).toContain('hubAnalyticsDesc');
    expect(host.textContent).toContain('hubAnalyticsOnHome');
    expect(host.textContent).toContain('hubCreatorViewsNote');
    expect(host.querySelector('a[href="/dashboard"]')?.textContent).toBe('hubNavOverview');
    expect(host.querySelector('.dash-bars')).toBeNull();
    expect(host.querySelector('.dash-ring')).toBeNull();
    expect(host.querySelectorAll('[role="progressbar"]')).toHaveLength(0);
  });
});
