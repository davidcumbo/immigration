// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReasonKind } from './bookingCardModel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../ui/Modal', () => ({
  Modal: ({ title, children }: { title: string; children: React.ReactNode }) =>
    createElement('section', { role: 'dialog', 'aria-label': title }, children),
}));

import { BookingReasonDialog } from './BookingReasonDialog';

let host: HTMLDivElement;
let root: Root;

function render(kind: ReasonKind, handlers: { onConfirm?: () => void; onClose?: () => void; error?: string | null; pending?: boolean; tone?: 'default' | 'dash' } = {}) {
  const onConfirm = vi.fn(handlers.onConfirm);
  const onClose = vi.fn(handlers.onClose);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(createElement(BookingReasonDialog, {
      kind,
      pending: handlers.pending ?? false,
      error: handlers.error ?? null,
      tone: handlers.tone,
      onConfirm,
      onClose,
    }));
  });
  return { onConfirm, onClose };
}

function type(text: string) {
  const field = host.querySelector('textarea');
  if (!field) throw new Error('no field');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function submit() {
  const form = host.querySelector('form');
  if (!form) throw new Error('no form');
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('the decline (optional reason)', () => {
  it('names the customer as the one who reads the reason, and confirms with no reason', () => {
    const { onConfirm } = render('reject');
    expect(host.textContent).toContain('bookingReasonShownToCustomer');
    expect(host.textContent).toContain('bookingReasonOptional');
    submit();
    expect(onConfirm).toHaveBeenCalledWith(null);
  });

  it('sends the trimmed reason it was given', () => {
    const { onConfirm } = render('reject');
    type('  Sem vaga esta semana  ');
    submit();
    expect(onConfirm).toHaveBeenCalledWith('Sem vaga esta semana');
  });
});

describe('the specialist\'s cancellation (required reason)', () => {
  it('refuses to send without a reason of three characters, and says so in red', () => {
    const { onConfirm } = render('cancel_specialist');
    submit();
    expect(onConfirm).not.toHaveBeenCalled();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('bookingReasonTooShort');
    expect(alert?.className).toContain('text-error');

    type('ab');
    submit();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('sends once the reason has three characters, and marks the field as required', () => {
    const { onConfirm } = render('cancel_specialist');
    expect(host.querySelector('textarea')?.getAttribute('aria-required')).toBe('true');
    type('Doença');
    submit();
    expect(onConfirm).toHaveBeenCalledWith('Doença');
  });
});

describe('the customer\'s cancellation (optional reason)', () => {
  it('names the specialist as the one who reads the reason', () => {
    const { onConfirm } = render('cancel_customer');
    expect(host.textContent).toContain('bookingReasonShownToSpecialist');
    submit();
    expect(onConfirm).toHaveBeenCalledWith(null);
  });
});

describe('the field, its counter and its message', () => {
  it('counts the characters against the limit of 300', () => {
    render('reject');
    type('abcd');
    expect(host.textContent).toContain('4/300');
  });

  it('takes the focus when it opens, so the reason can be written at once', () => {
    render('reject');
    expect(document.activeElement).toBe(host.querySelector('textarea'));
  });

  it('shows a refusal from the server as a red message beneath the field', () => {
    render('reject', { error: 'Este horário acabou de ser reservado' });
    const alerts = Array.from(host.querySelectorAll('[role="alert"]')).map((node) => node.textContent);
    expect(alerts).toContain('Este horário acabou de ser reservado');
  });

  it('keeps the confirm button busy while the answer is pending', () => {
    render('reject', { pending: true });
    const confirm = Array.from(host.querySelectorAll('button')).find((node) => node.type === 'submit');
    expect(confirm?.disabled).toBe(true);
    expect(confirm?.textContent).toBe('bookingSending');
  });

  it('closes through the back action', () => {
    const { onClose } = render('reject');
    const back = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'back');
    act(() => back?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the dashboard tone (the Hub)', () => {
  it("is the platform's own form by default", () => {
    render('reject');
    expect(host.querySelector('form')?.className).toBe('space-y-4');
    expect(host.querySelector('.dash-btn')).toBeNull();
  });

  it('draws the same dialog in the kit, which brings its own tokens because the dialog is portalled', () => {
    render('reject', { tone: 'dash' });
    expect(host.querySelector('form')?.className).toBe('dash hubd-reason');
    expect(host.querySelector('textarea')?.className).toBe('dash-textarea');
    expect(host.querySelector('button[type="submit"]')?.className).toBe('dash-btn dash-btn--ink');
    expect(host.querySelector('button[type="button"]')?.className).toBe('dash-btn');
  });

  it("keeps the rules: a specialist's cancellation still needs a reason, said in red", () => {
    const { onConfirm } = render('cancel_specialist', { tone: 'dash' });
    submit();
    expect(onConfirm).not.toHaveBeenCalled();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('bookingReasonTooShort');
    expect(alert?.className).toContain('text-error');
    type('Doença');
    submit();
    expect(onConfirm).toHaveBeenCalledWith('Doença');
  });
});
