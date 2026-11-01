// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECKOUT_STATUSES, toCheckoutState } from '../../lib/paymentContract';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));

import { PaymentReturnCard, type PaymentReturnCardState } from './PaymentReturnCard';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

type Props = React.ComponentProps<typeof PaymentReturnCard>;
const show = (props: Partial<Props> & { state: PaymentReturnCardState }) =>
  act(async () => root.render(<PaymentReturnCard purpose="credit_pack" {...props} />));
const card = () => host.querySelector<HTMLElement>('[data-state]');
const buttons = () => Array.from(host.querySelectorAll('button'));

describe('the words of each state (6.2)', () => {
  it.each([
    ['processing', ['payProcessingTitle', 'payProcessingBody']],
    ['creating', ['payProcessingTitle', 'payProcessingBody']],
    ['stillConfirming', ['payProcessingStill']],
    ['expired', ['payExpiredState']],
    ['failed', ['payFailedState']],
    ['review', ['payReviewBody']],
    ['closed', ['payClosedState']],
  ] as const)('%s says exactly its keys', async (state, keys) => {
    await show({ state });
    const lines = Array.from(host.querySelectorAll('p')).map((line) => line.textContent);
    expect(lines).toEqual([...keys]);
  });

  it('completed says the pack success for a pack and the plan success for a plan', async () => {
    await show({ state: 'completed', purpose: 'credit_pack' });
    expect(card()?.textContent).toBe('paySuccessPack');
    await show({ state: 'completed', purpose: 'ai_plan' });
    expect(card()?.textContent).toBe('aiSubscriptionCheckoutSuccess');
  });

  it('every state the server can report has a card with words', async () => {
    for (const status of CHECKOUT_STATUSES) {
      const state = toCheckoutState(status);
      await show({ state });
      expect(card()?.dataset.state).toBe(state);
      expect(card()?.textContent?.trim(), state).toMatch(/^[A-Za-z]+/);
    }
  });

  it('says the superseded note only for a completed payment that cancelled a bank-transfer request', async () => {
    await show({ state: 'completed', supersededRequest: true });
    expect(card()?.textContent).toContain('paySupersededNote');
    await show({ state: 'completed', supersededRequest: false });
    expect(card()?.textContent).not.toContain('paySupersededNote');
    await show({ state: 'review', supersededRequest: true });
    expect(card()?.textContent).not.toContain('paySupersededNote');
  });
});

describe('tone and live regions', () => {
  it('everything but a failed payment is information in a polite status region', async () => {
    for (const state of ['processing', 'stillConfirming', 'completed', 'expired', 'review', 'closed'] as const) {
      await show({ state });
      expect(card()?.getAttribute('role'), state).toBe('status');
      expect(host.innerHTML, state).not.toContain('error');
      expect(host.innerHTML, state).not.toMatch(/warning|danger|bg-red/);
    }
  });

  it('a failed payment is a red alert: text and border, no fill', async () => {
    await show({ state: 'failed' });
    const failed = card();
    expect(failed?.getAttribute('role')).toBe('alert');
    expect(failed?.className).toContain('border-error');
    expect(failed?.className).not.toMatch(/bg-(error|red|danger)/);
    expect(failed?.querySelector('p')?.className).toContain('text-error');
  });

  it('uses no yellow, amber, gradient or glow in any state', async () => {
    for (const state of ['processing', 'stillConfirming', 'completed', 'expired', 'failed', 'review', 'closed'] as const) {
      await show({ state, onOpenSupport: () => {}, onDismiss: () => {} });
      expect(host.innerHTML, state).not.toMatch(/amber|yellow|gold|gradient|glow|shadow-\[/);
    }
  });

  it('spins the progress icon only when motion is allowed, and hides it from screen readers', async () => {
    await show({ state: 'processing' });
    const icon = host.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('class')).toContain('motion-safe:animate-spin');
    expect(icon?.getAttribute('class')).not.toMatch(/(^|\s)animate-spin/);
  });
});

describe('the actions', () => {
  it('offers support only in review and closed, and only when the page gives a way', async () => {
    const onOpenSupport = vi.fn();
    for (const state of ['review', 'closed'] as const) {
      await show({ state, onOpenSupport });
      expect(buttons().map((button) => button.textContent), state).toEqual(['contactSupport']);
    }
    for (const state of ['processing', 'stillConfirming', 'completed', 'expired', 'failed'] as const) {
      await show({ state, onOpenSupport });
      expect(buttons(), state).toHaveLength(0);
    }
    await show({ state: 'review' });
    expect(buttons()).toHaveLength(0);
  });

  it('runs the page handler when support is pressed', async () => {
    const onOpenSupport = vi.fn();
    await show({ state: 'review', onOpenSupport });
    await act(async () => buttons()[0].click());
    expect(onOpenSupport).toHaveBeenCalledTimes(1);
  });

  it('can be dismissed once it has an answer, never while it is still working', async () => {
    const onDismiss = vi.fn();
    await show({ state: 'processing', onDismiss });
    expect(buttons()).toHaveLength(0);
    await show({ state: 'creating', onDismiss });
    expect(buttons()).toHaveLength(0);
    for (const state of ['stillConfirming', 'completed', 'expired', 'failed', 'review', 'closed'] as const) {
      await show({ state, onDismiss });
      expect(buttons().map((button) => button.textContent), state).toEqual(['close']);
    }
    await act(async () => buttons()[0].click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps touch targets at least 44 px', async () => {
    await show({ state: 'review', onOpenSupport: () => {}, onDismiss: () => {} });
    for (const button of buttons()) expect(button.className).toContain('min-h-11');
  });
});
