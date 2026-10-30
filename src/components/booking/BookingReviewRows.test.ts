// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { BookingReviewRows } from './BookingReviewRows';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;

function render(props: Partial<React.ComponentProps<typeof BookingReviewRows>> = {}): void {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(createElement(BookingReviewRows, {
      title: 'Consulta de visto',
      specialist: 'Ana Advogada',
      mode: 'standard',
      when: 'terça-feira, 3 de novembro, 10:00–10:45 WET',
      minutes: 45,
      price: 80,
      currency: 'EUR',
      confirmation: 'manual',
      customerZone: 'Europe/Lisbon',
      ...props,
    }));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

const labels = () => Array.from(host.querySelectorAll('dt')).map((node) => node.textContent);
const notes = () => Array.from(host.querySelectorAll('li')).map((node) => node.textContent);

describe('the review of a booking', () => {
  it('reads the booking line by line and states the rules the server enforces', () => {
    render();
    expect(labels()).toEqual(['bookingReviewService', 'specialist', 'bookingReviewMode', 'bookingReviewWhen', 'bookingReviewDuration', 'bookingReviewPrice', 'bookingReviewConfirmation']);
    expect(notes()).toEqual(['bookingPaymentNote', 'bookingHoldNote', 'bookingZoneShared']);
  });

  it('adds the lines and the rules of a negotiated quote after the booking\'s own, so the two reviews never disagree on the booking itself', () => {
    render({
      extraRows: [['panfiloQuoteAcceptNegotiated', 'válida até 30 jan'], ['panfiloQuoteRowTaxes', 'panfiloQuoteAcceptTaxesYes']],
      extraNotes: ['panfiloQuoteAcceptPayment', 'panfiloQuoteAcceptReveal'],
    });
    expect(labels().slice(-2)).toEqual(['panfiloQuoteAcceptNegotiated', 'panfiloQuoteRowTaxes']);
    expect(host.textContent).toContain('válida até 30 jan');
    expect(notes()).toEqual(['bookingPaymentNote', 'bookingHoldNote', 'bookingZoneShared', 'panfiloQuoteAcceptPayment', 'panfiloQuoteAcceptReveal']);
  });
});
