import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CANCEL_TIMEOUT_MS, CONFIRM_TIMEOUT_MS, METHODS_TIMEOUT_MS, START_TIMEOUT_MS } from '../../../src/lib/paymentsClient';
import { FINISH_ATTEMPTS, MAX_ACCOUNT_AGE_HOURS, parseSwitchRequest } from './admin';
import { CREATE_TIMEOUT_MS } from './checkout';
import { PROVIDER_READ_TIMEOUT_MS } from './process';
import { HEALTH_EVERY_N_TICKS, RECONCILE_EVERY_N_TICKS, RECONCILE_MAX_PAGES } from './sweeper';
import { CLAIM_TIMEOUT_MS, CLAIM_TOTAL_MS, HANDYPAY_WEBHOOK_MAX_BODY_BYTES } from './webhook';

/**
 * The numbers the runbook and the design state as facts, each written down once. A test that computes its expectation from the
 * constant itself cannot see the constant change (a mutation of any of these survived the whole suite, L7-3 and L7-4): these
 * assert the literal, so raising one is a visible decision in a diff and not a silent edit.
 */
describe('limits that are stated as facts', () => {
  it('the body the webhook reads BEFORE it has checked a signature is at most 256 KiB', () => {
    expect(HANDYPAY_WEBHOOK_MAX_BODY_BYTES).toBe(262_144);
  });

  it('the webhook claim waits 4 s per attempt and 6 s in all, inside HandyPay ten', () => {
    expect(CLAIM_TIMEOUT_MS).toBe(4_000);
    expect(CLAIM_TOTAL_MS).toBe(6_000);
  });

  it('HandyPay is waited for 10 s on a read and 15 s on the creation of a session', () => {
    expect(PROVIDER_READ_TIMEOUT_MS).toBe(10_000);
    expect(CREATE_TIMEOUT_MS).toBe(15_000);
  });

  it('the health poll reads every third tick (96 reads a day), the reconciliation once a day over at most 10 pages', () => {
    expect(HEALTH_EVERY_N_TICKS).toBe(3);
    expect(RECONCILE_EVERY_N_TICKS).toBe(288);
    expect(RECONCILE_MAX_PAGES).toBe(10);
    expect((24 * 60) / 5 / HEALTH_EVERY_N_TICKS).toBe(96);
  });

  it('a refund is settled with two writes at most', () => {
    expect(FINISH_ATTEMPTS).toBe(2);
  });

  it('the minimum account age a staff request may name is the database ceiling', () => {
    expect(MAX_ACCOUNT_AGE_HOURS).toBe(720);
    expect(parseSwitchRequest({ mode: 'on', min_account_age_hours: 720 })).toEqual({ mode: 'on', min_account_age_hours: 720 });
    expect(parseSwitchRequest({ mode: 'on', min_account_age_hours: 721 })).toBeNull();
    expect(readFileSync(new URL('../../../supabase/migrations/20261101130000_payments_core.sql', import.meta.url), 'utf8')).toContain('min_account_age_hours integer not null default 24 check (min_account_age_hours between 0 and 720)');
  });

  it('the browser waits 10 s for the methods, 30 s to start, 20 s to confirm and 30 s to cancel', () => {
    expect(METHODS_TIMEOUT_MS).toBe(10_000);
    expect(START_TIMEOUT_MS).toBe(30_000);
    expect(CONFIRM_TIMEOUT_MS).toBe(20_000);
    expect(CANCEL_TIMEOUT_MS).toBe(30_000);
  });
});
