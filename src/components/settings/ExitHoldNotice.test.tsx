// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ language: 'pt' }));
const DICTIONARY: Record<string, string> = {
  accountExitHeldOne: 'Tem 1 serviço. Depois de: {date}.',
  accountExitHeldMany: 'Tem {count} serviços. Depois de: {date}.',
  accountExitHeldGeneric: 'Tem serviços.',
};
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => DICTIONARY[key] ?? key, language: mocks.language }) }));

import { ExitHoldNotice, exitHoldMessage } from './ExitHoldNotice';

const UNTIL = '2026-11-20T15:00:00.000Z';
const t = (key: string) => DICTIONARY[key] ?? key;

describe('exitHoldMessage', () => {
  it('says how many and the day the last one ends, in the reader\'s language', () => {
    const many = exitHoldMessage({ count: 3, until: UNTIL }, t, 'pt');
    expect(many).toMatch(/^Tem 3 serviços\. Depois de: .*novembro.*2026.*\.$/);
    expect(exitHoldMessage({ count: 3, until: UNTIL }, t, 'en')).toMatch(/November.*2026/);
  });

  it('is the singular sentence for one service', () => {
    expect(exitHoldMessage({ count: 1, until: UNTIL }, t, 'pt')).toMatch(/^Tem 1 serviço\. Depois de: /);
  });

  it('leaves no placeholder behind', () => {
    expect(exitHoldMessage({ count: 2, until: UNTIL }, t, 'pt')).not.toMatch(/[{}]/);
  });

  it('is the generic sentence when the numbers are not known', () => {
    expect(exitHoldMessage(null, t, 'pt')).toBe('Tem serviços.');
    expect(exitHoldMessage({ count: 0, until: null }, t, 'pt')).toBe('Tem serviços.');
    expect(exitHoldMessage({ count: 2, until: null }, t, 'pt')).toBe('Tem serviços.');
  });
});

describe('ExitHoldNotice', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    mocks.language = 'pt';
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('is an alert in red text, never a red fill', () => {
    act(() => root.render(<ExitHoldNotice hold={{ count: 2, until: UNTIL }} />));
    const notice = host.querySelector('[role="alert"]');
    expect(notice?.textContent).toMatch(/^Tem 2 serviços\./);
    expect(notice?.className).toContain('text-error');
    expect(notice?.className).not.toMatch(/bg-/);
  });
});
