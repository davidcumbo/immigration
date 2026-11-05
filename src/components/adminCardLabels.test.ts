import { describe, expect, it } from 'vitest';
import { CHECKOUT_STATUSES } from '../lib/paymentContract';
import en from '../lib/i18n/locales/en';
import pt from '../lib/i18n/locales/pt';
import es from '../lib/i18n/locales/es';
import fr from '../lib/i18n/locales/fr';
import { CHECKOUT_STATUS_KEYS, EVENT_STATUS_KEYS, reviewReasonLabel } from './adminCardLabels';

const DICTIONARIES = { en, pt, es, fr };
const REVIEW_REASONS = [
  'livemode_mismatch', 'incomplete_facts', 'amount_mismatch', 'currency_mismatch', 'user_gone', 'item_gone', 'plan_gone',
  'subscription_missing', 'period_invalid', 'duplicate_subscription', 'manual_overlap', 'duplicate_payment', 'dispute_opened',
  'apply_error', 'ads_reversal_failed',
];

describe('the words of the card-payments panel', () => {
  it('has a status for every checkout status and every delivery status, in four languages', () => {
    expect(Object.keys(CHECKOUT_STATUS_KEYS).sort()).toEqual([...CHECKOUT_STATUSES].sort());
    for (const [language, dictionary] of Object.entries(DICTIONARIES)) {
      for (const key of [...Object.values(CHECKOUT_STATUS_KEYS), ...Object.values(EVENT_STATUS_KEYS)]) {
        expect(dictionary[key], `${language} ${key}`).toBeTruthy();
      }
    }
  });

  it('says every review reason the database can write as a sentence, never as the token', () => {
    for (const [language, dictionary] of Object.entries(DICTIONARIES)) {
      const t = (key: string) => dictionary[key] ?? '';
      for (const reason of REVIEW_REASONS) {
        const label = reviewReasonLabel(reason, t);
        expect(label, `${language} ${reason}`).not.toBe(reason);
        expect(label, `${language} ${reason}`).not.toMatch(/_/);
      }
    }
  });

  it('shows a reason it has no words for as it is, rather than hiding it, and does not mistake an inherited property for one', () => {
    const t = (key: string) => key;
    expect(reviewReasonLabel('ads_insufficient_funds', t)).toBe('ads_insufficient_funds');
    expect(reviewReasonLabel('constructor', t)).toBe('constructor');
  });
});
