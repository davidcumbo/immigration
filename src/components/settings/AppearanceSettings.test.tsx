// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({ theme: 'dark', chosen: [] as string[] }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
const navigated = vi.hoisted(() => [] as string[]);
vi.mock('react-router-dom', () => ({ useNavigate: () => (to: string) => navigated.push(to) }));
vi.mock('../../lib/ThemeContext', () => ({ useTheme: () => ({ theme: state.theme, setTheme: (next: string) => state.chosen.push(next) }) }));

import { AppearanceSettings } from './AppearanceSettings';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  Object.assign(state, { theme: 'dark', chosen: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Settings › Aparência', () => {
  it('shows a preview of each of the four looks, each in its own colours, the current one checked', () => {
    act(() => root.render(<AppearanceSettings />));
    const options = Array.from(host.querySelectorAll('[role="radio"]'));
    expect(options.map((o) => o.textContent)).toEqual(['darkMode', 'lightMode', 'pinkMode', 'monoMode']);
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'false']);
    for (const look of ['dark', 'light', 'pink', 'mono']) expect(host.querySelector(`.appearance-preview--${look}`), look).not.toBeNull();
    expect(host.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('appearance');
  });

  it('tapping a mode chooses it', () => {
    act(() => root.render(<AppearanceSettings />));
    act(() => (host.querySelectorAll('[role="radio"]')[1] as HTMLButtonElement).click());
    expect(state.chosen).toEqual(['light']);
    act(() => (host.querySelectorAll('[role="radio"]')[2] as HTMLButtonElement).click());
    act(() => (host.querySelectorAll('[role="radio"]')[3] as HTMLButtonElement).click());
    expect(state.chosen).toEqual(['light', 'pink', 'mono']);
  });

  it('shows the way to Acessibilidade for whoever needs help to see', () => {
    act(() => root.render(<AppearanceSettings />));
    expect(host.textContent).toContain('appearanceA11yTitle');
    const open = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('appearanceA11yOpen')) as HTMLButtonElement;
    act(() => open.click());
    expect(navigated.at(-1)).toBe('/settings?section=accessibility');
  });

  it('Pink shows as chosen when it is the look', () => {
    state.theme = 'pink';
    act(() => root.render(<AppearanceSettings />));
    const options = Array.from(host.querySelectorAll('[role="radio"]'));
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false']);
  });
});
