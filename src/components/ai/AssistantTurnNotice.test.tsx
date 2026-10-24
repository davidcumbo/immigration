// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TurnFailure } from '../../lib/assistantTurnRetry';

const mocks = vi.hoisted(() => ({ t: (key: string) => `t:${key}` }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'pt' }) }));

import { AssistantTurnNotice } from './AssistantTurnNotice';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onRetry = vi.fn();

function render(failure: TurnFailure | null) {
  act(() => {
    root.render(<MemoryRouter><AssistantTurnNotice failure={failure} onRetry={onRetry} /></MemoryRouter>);
  });
}

const failure = (overrides: Partial<TurnFailure> = {}): TurnFailure => ({ messageKey: 'assistantErrorBusy', detail: null, action: 'retry', retryAt: null, ...overrides });
const button = () => host.querySelector('button');

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  onRetry.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('AssistantTurnNotice — where the answer would have been', () => {
  it('draws nothing while there is nothing to say', () => {
    render(null);
    expect(host.innerHTML).toBe('');
  });

  it('says why in red — an error is always red — and tries the same question again on the button', () => {
    render(failure());
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('t:assistantErrorBusy');
    expect(alert?.querySelector('p')?.className).toContain('text-error');
    expect(alert?.querySelector('svg')?.getAttribute('class')).toContain('text-error');
    expect(button()?.textContent).toContain('t:retry');
    act(() => button()?.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the words that say what to fix under the reason', () => {
    render(failure({ messageKey: 'assistantErrorInvalid', detail: 'Este documento ainda não tem ficheiro.', action: 'none' }));
    expect(host.textContent).toContain('t:assistantErrorInvalid');
    expect(host.textContent).toContain('Este documento ainda não tem ficheiro.');
    // Trying again cannot help: there is nothing to press.
    expect(button()).toBeNull();
  });

  it('keeps the button locked during a rate limit’s short wait, then unlocks it', () => {
    vi.useFakeTimers();
    render(failure({ messageKey: 'assistantErrorRateLimited', action: 'retry_later', retryAt: Date.now() + 10_000 }));
    expect(button()?.disabled).toBe(true);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(button()?.disabled).toBe(false);
  });

  it('offers a way back in for a lost session, and no retry', () => {
    render(failure({ messageKey: 'assistantErrorSession', action: 'signin' }));
    expect(button()).toBeNull();
    const link = host.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/auth');
    expect(link?.textContent).toBe('t:signIn');
  });
});
