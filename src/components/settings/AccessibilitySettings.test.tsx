// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const system = vi.hoisted(() => ({ moreContrast: false }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => () => undefined }));

import { AccessibilitySettings } from './AccessibilitySettings';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  system.moreContrast = false;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() { return query === '(prefers-contrast: more)' && system.moreContrast; },
    addEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  for (const key of ['textScale', 'readingSpacing', 'contrast'] as const) delete document.documentElement.dataset[key];
});

const range = () => host.querySelector('input[type="range"]') as HTMLInputElement;
const switches = () => Array.from(host.querySelectorAll('[role="switch"]')) as HTMLButtonElement[];
function slide(to: number) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(range(), String(to));
    range().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Settings › Acessibilidade › Visão', () => {
  it('the text size is a labelled slider that says the size in words', () => {
    act(() => root.render(<AccessibilitySettings />));
    expect(range().getAttribute('aria-labelledby')).toBe('vision-size-label');
    expect(range().getAttribute('aria-valuetext')).toBe('100%');
    slide(3);
    expect(range().getAttribute('aria-valuetext')).toBe('150%');
    expect(document.documentElement.dataset.textScale).toBe('1.5');
    expect(host.querySelector('.vision-size-value')?.textContent).toBe('150%');
  });

  it('reading spacing and high contrast switch the page', () => {
    act(() => root.render(<AccessibilitySettings />));
    const [spacing, contrast, motion] = switches();
    expect(switches()).toHaveLength(3);
    act(() => spacing.click());
    act(() => contrast.click());
    expect(document.documentElement.dataset).toMatchObject({ readingSpacing: 'true', contrast: 'high' });
    expect(motion.getAttribute('aria-label')).toBe('a11yReduceMotion');
  });

  it('when the device asks for more contrast, the switch shows it on and says why', () => {
    system.moreContrast = true;
    act(() => root.render(<AccessibilitySettings />));
    const contrast = switches()[1];
    expect(contrast.getAttribute('aria-checked')).toBe('true');
    expect(contrast.disabled).toBe(true);
    expect(host.textContent).toContain('a11yHighContrastSystem');
  });
});
