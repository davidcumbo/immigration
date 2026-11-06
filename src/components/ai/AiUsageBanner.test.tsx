// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('./AiBuyModal', () => ({
  AiBuyModal: ({ focus, onClose }: { focus: string; onClose: () => void }) => (
    <div data-testid="buy-modal" data-focus={focus}><button type="button" onClick={onClose}>close-buy</button></div>
  ),
}));
vi.mock('./AiUsageModal', () => ({ AiUsageModal: () => <div data-testid="usage-modal" /> }));

import { AiLimitInlineNotice, AiUsageBanner } from './AiUsageBanner';
import { AiLimitError } from '../../lib/aiClient';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from '../../lib/nativeBridge';
import type { AiUsageStatus } from '../../lib/aiUsageClient';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); resetNativeBridge(); });

const limitError = (type: 'credits' | 'session' | 'week') => ({ limit: { type, resetsAt: null } }) as unknown as AiLimitError;
const usage = (percent: number) => ({
  session: { limit: 100, percent, remaining: 100 - percent, resets_at: null, window_hours: 5 },
  week: { limit: 0, percent: 0, remaining: 0, resets_at: null },
  advanced: { limit: 0, percent: 0, remaining: 0, resets_at: null },
}) as unknown as AiUsageStatus;
const button = (label: string) => Array.from(host.querySelectorAll('button')).find((node) => node.textContent === label) as HTMLButtonElement;

describe('the warning above the composer: the way out opens in place', () => {
  it('an empty wallet offers "buy credits", and the button opens the modal on the credits', () => {
    act(() => root.render(<AiUsageBanner usage={null} limitError={limitError('credits')} />));
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.querySelector('a[href="/credits"]')).toBeNull();
    act(() => button('aiUsageBuyCredits').click());
    expect(host.querySelector('[data-testid="buy-modal"]')?.getAttribute('data-focus')).toBe('credits');
    act(() => button('close-buy').click());
    expect(host.querySelector('[data-testid="buy-modal"]')).toBeNull();
  });

  it('a used-up plan window offers "change plan", on the plans — also for the soft warning before the limit', () => {
    act(() => root.render(<AiUsageBanner usage={null} limitError={limitError('week')} />));
    act(() => button('aiBuyUpgradePlan').click());
    expect(host.querySelector('[data-testid="buy-modal"]')?.getAttribute('data-focus')).toBe('plan');
    act(() => root.render(<AiUsageBanner usage={usage(90)} limitError={null} />));
    expect(button('aiBuyUpgradePlan')).toBeDefined();
  });

  it('keeps the warning red (text and border, no fill) and still offers the usage panel and the dismiss', () => {
    act(() => root.render(<AiUsageBanner usage={null} limitError={limitError('session')} onDismissLimitError={() => undefined} />));
    const alert = host.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.className).toContain('border-error');
    expect(alert.className).not.toMatch(/\bbg-/);
    expect(alert.querySelector('.text-error')).not.toBeNull();
    expect(button('aiUsageViewUsage')).toBeDefined();
    expect(alert.querySelector('[aria-label="aiUsageDismiss"]')).not.toBeNull();
  });

  it('the line in the transcript carries the same button', () => {
    act(() => root.render(<AiLimitInlineNotice limitError={limitError('credits')} />));
    act(() => button('aiUsageBuyCredits').click());
    expect(host.querySelector('[data-testid="buy-modal"]')?.getAttribute('data-focus')).toBe('credits');
    act(() => root.render(<AiLimitInlineNotice limitError={null} />));
    expect(host.innerHTML).toBe('');
  });
});

describe('in the native app nothing is for sale', () => {
  beforeEach(() => installNativeBridge({ platform: 'ios', appVersion: '1.0.0' } as unknown as NativeBridge));

  it('the warning still says what happened and offers the usage, but no way to buy credits or a plan', () => {
    act(() => root.render(<AiUsageBanner usage={null} limitError={limitError('credits')} />));
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(button('aiUsageViewUsage')).toBeDefined();
    expect(button('aiUsageBuyCredits')).toBeUndefined();
    expect(button('aiBuyUpgradePlan')).toBeUndefined();
    expect(host.querySelector('[data-testid="buy-modal"]')).toBeNull();
    act(() => root.render(<AiUsageBanner usage={usage(90)} limitError={null} />));
    expect(button('aiBuyUpgradePlan')).toBeUndefined();
  });

  it('the line in the transcript states the limit and nothing else', () => {
    act(() => root.render(<AiLimitInlineNotice limitError={limitError('credits')} />));
    expect(host.querySelector('p')?.textContent).toContain('aiUsageOutOfCredits');
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('p')?.textContent).not.toContain(' · aiUsageBuyCredits');
  });
});
