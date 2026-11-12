// @vitest-environment jsdom
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutState, ConfirmResponse, MethodsResponse } from '../lib/paymentContract';

const CHECKOUT_ID = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';
const USER_ID = 'user-1';
const PERIOD_END = '2027-03-14T12:00:00.000Z';

const mocks = vi.hoisted(() => ({
  language: 'en' as 'en' | 'pt' | 'es' | 'fr',
  addToast: vi.fn(),
  navigate: vi.fn(),
  openMessages: vi.fn(),
  getCardMethods: vi.fn(),
  startCardCheckout: vi.fn(),
  confirmCardCheckout: vi.fn(),
  cancelCardSubscription: vi.fn(),
  navigateToCheckout: vi.fn(),
  requestCreditPurchase: vi.fn(),
  requestSubscription: vi.fn(),
  getWallet: vi.fn(),
  getPackages: vi.fn(),
  getPlans: vi.fn(),
  getMyUsageStatus: vi.fn(),
  getMyPendingPurchaseRequest: vi.fn(),
}));

// The REAL dictionaries: the closed-state test reads what a member would read, in all four languages.
vi.mock('../lib/LanguageContext', async () => {
  const [en, pt, es, fr] = await Promise.all([
    import('../lib/i18n/locales/en'), import('../lib/i18n/locales/pt'),
    import('../lib/i18n/locales/es'), import('../lib/i18n/locales/fr'),
  ]);
  const dictionaries: Record<string, Record<string, string>> = { en: en.default, pt: pt.default, es: es.default, fr: fr.default };
  return {
    useLanguage: () => ({ t: (key: string) => dictionaries[mocks.language][key] ?? '', language: mocks.language }),
  };
});
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: USER_ID } } }) }));
vi.mock('../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../lib/supabase', () => ({ supabase: {} }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}));
vi.mock('recharts', () => {
  const Nothing = () => null;
  return { Area: Nothing, AreaChart: Nothing, CartesianGrid: Nothing, ResponsiveContainer: Nothing, Tooltip: Nothing, XAxis: Nothing, YAxis: Nothing };
});
vi.mock('../lib/navigateToCheckout', () => ({ navigateToCheckout: mocks.navigateToCheckout }));
vi.mock('../lib/creditsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/creditsClient')>()),
  getWallet: mocks.getWallet,
  getTransactions: async () => [],
  getPurchases: async () => [],
  getPackages: mocks.getPackages,
  getCosts: async () => [],
  getMyPendingPurchaseRequest: mocks.getMyPendingPurchaseRequest,
  requestCreditPurchase: mocks.requestCreditPurchase,
  cancelMyPurchaseRequest: async () => undefined,
}));
vi.mock('../lib/aiUsageClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/aiUsageClient')>()),
  getMyUsageStatus: mocks.getMyUsageStatus,
  getPlans: mocks.getPlans,
  requestSubscription: mocks.requestSubscription,
  cancelMyRequest: async () => undefined,
}));
vi.mock('../lib/paymentsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/paymentsClient')>()),
  getCardMethods: mocks.getCardMethods,
  startCardCheckout: mocks.startCardCheckout,
  confirmCardCheckout: mocks.confirmCardCheckout,
  cancelCardSubscription: mocks.cancelCardSubscription,
}));
// The real loop with no waiting between its attempts: every attempt still goes through the real stop rules.
vi.mock('../lib/paymentSettle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/paymentSettle')>();
  // An attempt count the page chose itself (a resumed checkout is asked once) stays as the page chose it.
  return { ...real, settleCheckout: (options: Parameters<typeof real.settleCheckout>[0]) => real.settleCheckout({ ...options, offsetsMs: options.offsetsMs?.map(() => 0) ?? [0, 0, 0] }) };
});

import { formatPrice } from '../lib/creditsClient';
import { localeTag } from '../lib/i18n/language';
import { PaymentRequestError } from '../lib/paymentsClient';
import { readPendingCheckout, rememberPendingCheckout } from '../lib/paymentReturn';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from '../lib/nativeBridge';
import { CreditsPage } from './CreditsPage';
import enDictionary from '../lib/i18n/locales/en';
import ptDictionary from '../lib/i18n/locales/pt';
import esDictionary from '../lib/i18n/locales/es';
import frDictionary from '../lib/i18n/locales/fr';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PACKS = [
  { id: 'pack-1', name: 'Starter', credits_amount: 100, price_cents: 499, currency: 'usd', is_active: true, sort_order: 1 },
  { id: 'pack-2', name: 'Plus', credits_amount: 300, price_cents: 999, currency: 'usd', is_active: true, sort_order: 2 },
];
const PLAN_FIELDS = {
  description_pt: null, description_en: null, currency: 'usd', billing_interval: 'monthly' as const, session_window_hours: 5,
  session_limit: 40, weekly_limit: 400, weekly_advanced_limit: 0, included_credits: 0, is_default: false, is_active: true,
  perks_pt: null, perks_en: null,
};
const PLANS = [
  { ...PLAN_FIELDS, id: 'plan-free', code: 'free', name: 'Free', price_amount: 0, is_default: true, sort_order: 0 },
  { ...PLAN_FIELDS, id: 'plan-1', code: 'passport', name: 'Passport', price_amount: 14.99, sort_order: 1 },
  { ...PLAN_FIELDS, id: 'plan-2', code: 'visa', name: 'Visa', price_amount: 74.99, billing_interval: 'quarterly' as const, sort_order: 2 },
];

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.language = 'en';
  window.history.replaceState(null, '', '/credits');
  sessionStorage.clear();
  mocks.getWallet.mockResolvedValue({ id: USER_ID, balance: 5, lifetime_purchased: 10, lifetime_used: 5, created_at: '', updated_at: '' });
  mocks.getPackages.mockResolvedValue(PACKS);
  mocks.getPlans.mockResolvedValue(PLANS);
  mocks.getMyUsageStatus.mockResolvedValue(null);
  mocks.getMyPendingPurchaseRequest.mockResolvedValue(null);
  mocks.getCardMethods.mockResolvedValue(null);
  mocks.requestCreditPurchase.mockResolvedValue(undefined);
  mocks.requestSubscription.mockResolvedValue(undefined);
  mocks.startCardCheckout.mockResolvedValue({ mode: 'hosted', url: 'https://pay.example/session', checkout_id: CHECKOUT_ID, reused: false });
  mocks.navigateToCheckout.mockReturnValue(true);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); });
const pageshow = (persisted: boolean) => act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })); });

const PASSPORT = '/credits?section=plan&plan=plan-1';
const VISA = '/credits?section=plan&plan=plan-2';

async function openPage(entry = '/credits') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}><CreditsPage /></MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await flush();
}

/** The overview's tool rows are buttons named by the dictionary; the page opens on the overview. */
async function openSection(label: string) {
  const row = Array.from(document.body.querySelectorAll('nav button')).find((button) => button.textContent?.includes(label));
  if (!row) throw new Error(`no tool row ${label}`);
  await click(row);
  await flush();
}

const buttonsLabelled = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent?.trim() === label);
/** The pack rows: each is named "<buy now>: <pack>" for assistive technology, so the label is a prefix. */
const packButtons = (label: string = en.buyNow) => Array.from(document.body.querySelectorAll<HTMLButtonElement>(`button[aria-label^="${label}:"]`));
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const inSheet = (label: string): HTMLButtonElement => {
  const found = Array.from(dialog()?.querySelectorAll('button') ?? []).find((button) => button.textContent?.includes(label));
  if (!found) throw new Error(`no sheet button ${label}`);
  return found;
};
const toasts = (kind: string) => mocks.addToast.mock.calls.filter(([, type]) => type === kind).map(([text]) => text);

function methods(items: Record<string, { amount_minor: number; currency: string }>, extra: Partial<MethodsResponse> = {}, purpose: MethodsResponse['purpose'] = 'credit_pack'): MethodsResponse {
  return { purpose, card: { open: true, items }, ...extra };
}

function confirmed(state: CheckoutState, extra: Partial<ConfirmResponse['checkout']> = {}): ConfirmResponse {
  return {
    settled: state === 'completed',
    checkout: { id: CHECKOUT_ID, purpose: 'credit_pack', state, amount_minor: 499, currency: 'usd', completed_at: null, failure_code: null, superseded_request: false, ...extra },
  };
}

const DICTIONARIES = { en: enDictionary, pt: ptDictionary, es: esDictionary, fr: frDictionary };
const en = enDictionary;

// A card word in any of the four languages (whole words: "cartel" or "discard" are not it).
const CARD_WORD = /\b(card|cartão|tarjeta|carte)\b/i;

describe('card closed: the screen is today\'s, with the one deliberate text change', () => {
  it('asks the server about card only on the screen that sells, and never delays the page', async () => {
    mocks.getCardMethods.mockReturnValue(new Promise(() => {}));
    await openPage();
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
    await openSection(en.buyCredits);
    expect(mocks.getCardMethods).toHaveBeenCalledWith('credit_pack', USER_ID);
    // The answer never arrives and the packs are there, with their buttons, regardless.
    expect(packButtons()).toHaveLength(2);
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
  });

  it.each(['en', 'pt', 'es', 'fr'] as const)('packs in %s: manual description, one manual button each, no card word anywhere', async (language) => {
    mocks.language = language;
    await openPage();
    const dictionary = DICTIONARIES[language];
    await openSection(dictionary.buyCredits);
    const text = document.body.textContent ?? '';
    expect(text).toContain(dictionary.buyCreditsDescManual);
    expect(text).not.toContain(dictionary.buyCreditsDesc);
    expect(text).not.toMatch(CARD_WORD);
    const buy = packButtons(dictionary.buyNow);
    expect(buy).toHaveLength(2);
    await click(buy[0]);
    expect(mocks.requestCreditPurchase).toHaveBeenCalledWith('pack-1');
    expect(dialog()).toBeNull();
  });

  it.each(['en', 'pt', 'es', 'fr'] as const)('a plan in %s: one manual Subscribe, no card word anywhere', async (language) => {
    mocks.language = language;
    await openPage(PASSPORT);
    const dictionary = DICTIONARIES[language];
    expect(document.body.textContent ?? '').not.toMatch(CARD_WORD);
    const subscribe = buttonsLabelled(dictionary.aiPlanSubscribeButton);
    expect(subscribe).toHaveLength(1);
    await click(subscribe[0]);
    expect(mocks.requestSubscription).toHaveBeenCalledWith('plan-1', 1);
    expect(dialog()).toBeNull();
  });

  it.each([
    ['a failed request', () => Promise.reject(new PaymentRequestError('provider_unavailable'))],
    ['an unusable answer', () => Promise.resolve(null)],
    ['card switched off', () => Promise.resolve({ purpose: 'credit_pack', card: { open: false, items: { 'pack-1': { amount_minor: 499, currency: 'usd' } } } })],
  ])('%s leaves the manual screen: no sheet, no banner', async (_name, answer) => {
    mocks.getCardMethods.mockImplementation(() => answer().catch(() => null));
    await openPage();
    await openSection(en.buyCredits);
    expect(document.body.textContent).toContain(en.buyCreditsDescManual);
    await click(packButtons()[0]);
    expect(mocks.requestCreditPurchase).toHaveBeenCalledWith('pack-1');
    expect(dialog()).toBeNull();
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('card open for a pack: both ways to pay, chosen by the member', () => {
  beforeEach(() => {
    // Card is open for pack-1 only: pack-2 is not enabled for card and stays manual-only.
    mocks.getCardMethods.mockResolvedValue(methods({ 'pack-1': { amount_minor: 499, currency: 'usd' } }));
  });

  it('describes both methods and opens the sheet, titled with the pack and the price the card charges', async () => {
    await openPage();
    await openSection(en.buyCredits);
    expect(document.body.textContent).toContain(en.buyCreditsDesc);
    await click(packButtons()[0]);
    expect(dialog()).not.toBeNull();
    expect(dialog()?.getAttribute('aria-label')).toBe(`Starter · ${formatPrice(499, 'usd')}`);
    expect(dialog()?.textContent).toContain(en.payMethodCardPromise);
    expect(dialog()?.textContent).toContain(en.payMethodManualPromise);
    expect(mocks.requestCreditPurchase).not.toHaveBeenCalled();
  });

  it('an item card is not open for keeps today\'s single manual button, with no sheet', async () => {
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[1]);
    expect(mocks.requestCreditPurchase).toHaveBeenCalledWith('pack-2');
    expect(dialog()).toBeNull();
  });

  it('a tap on a pack before the methods answer waits for it, so the card choice is not skipped by a slow network', async () => {
    let answer!: (value: MethodsResponse) => void;
    mocks.getCardMethods.mockReturnValue(new Promise<MethodsResponse>((resolve) => { answer = resolve; }));
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[0]);
    expect(mocks.requestCreditPurchase).not.toHaveBeenCalled();
    expect(packButtons().every((button) => button.disabled)).toBe(true);
    await act(async () => answer(methods({ 'pack-1': { amount_minor: 499, currency: 'usd' } })));
    await flush();
    expect(mocks.requestCreditPurchase).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
    expect(packButtons().every((button) => !button.disabled)).toBe(true);
  });

  it('the bank-transfer option runs today\'s unchanged request and closes the sheet', async () => {
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[0]);
    await click(inSheet(en.payMethodManualTitle));
    await flush();
    expect(mocks.requestCreditPurchase).toHaveBeenCalledWith('pack-1');
    // The member stays on the page: the chat never opens by itself (the owner, 2026-11-06).
    expect(mocks.openMessages).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('mentions the pending bank-transfer request in the sheet only for the pack that has one', async () => {
    mocks.getMyPendingPurchaseRequest.mockResolvedValue({ id: 'req-1', user_id: USER_ID, package_id: 'pack-1', credits_amount: 100, status: 'pending', note: null, created_at: '' });
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[0]);
    expect(dialog()?.textContent).toContain(en.payPendingRequestNote);
  });

  it('card starts one checkout, remembers it and leaves; a bfcache return frees the buttons', async () => {
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[0]);
    const card = inSheet(en.payMethodCardTitle);
    await click(card);
    await flush();
    expect(mocks.startCardCheckout).toHaveBeenCalledWith('credit_pack', 'pack-1', USER_ID);
    expect(mocks.navigateToCheckout).toHaveBeenCalledWith('https://pay.example/session');
    expect(readPendingCheckout()?.checkoutId).toBe(CHECKOUT_ID);
    // Leaving: the sheet is still there and busy, so a second click cannot start a second checkout.
    expect(dialog()).not.toBeNull();
    expect(card.disabled).toBe(true);
    await click(card);
    expect(mocks.startCardCheckout).toHaveBeenCalledTimes(1);

    await pageshow(false);
    expect(dialog()).not.toBeNull();
    await pageshow(true);
    expect(dialog()).toBeNull();
    // Back from the hosted page through the cache means he left without paying: nothing stays to be resumed.
    expect(readPendingCheckout()).toBeNull();
    expect(packButtons().every((button) => !button.disabled)).toBe(true);
    await click(packButtons()[0]);
    expect(inSheet(en.payMethodCardTitle).disabled).toBe(false);
  });

  it('a card start that fails says so in red text inside the sheet and keeps the manual option', async () => {
    mocks.startCardCheckout.mockRejectedValue(new PaymentRequestError('card_unavailable'));
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[0]);
    const card = inSheet(en.payMethodCardTitle);
    await click(card);
    await flush();
    const alert = dialog()?.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(en.payCardUnavailable);
    expect(alert?.className).toContain('text-error');
    expect(card.disabled).toBe(false);
    expect(mocks.navigateToCheckout).not.toHaveBeenCalled();
  });
});

/** The usage snapshot of a member whose plan `planId` is active until PERIOD_END. */
function usageWithActivePlan(planId: string) {
  const plan = PLANS.find((candidate) => candidate.id === planId);
  const window = { used: 0, limit: 40, remaining: 40, percent: 0, resets_at: null };
  return {
    plan: { id: plan.id, code: plan.code, name: plan.name, is_default: false, price_amount: plan.price_amount, currency: plan.currency, billing_interval: plan.billing_interval, session_window_hours: 5, session_limit: 40, weekly_limit: 400, weekly_advanced_limit: 0, perks_pt: null, perks_en: null },
    subscription: { id: 'sub-1', status: 'active' as const, current_period_start: '2027-02-14T12:00:00.000Z', current_period_end: PERIOD_END },
    session: { ...window, window_hours: 5, started_at: null },
    week: { ...window, starts_at: '2027-03-08T00:00:00.000Z' },
    advanced: { ...window, starts_at: '2027-03-08T00:00:00.000Z' },
    credits: { balance: 0 },
    pending_request: null,
  };
}

const planMethods = (items: Record<string, { amount_minor: number; currency: string }>, subscription?: MethodsResponse['subscription']) =>
  methods(items, { subscription }, 'ai_plan');

function answerPlanMethods(answer: MethodsResponse | null) {
  mocks.getCardMethods.mockImplementation(async (purpose: string) => (purpose === 'ai_plan' ? answer : null));
}

describe('card open for a plan: the Subscribe button becomes the choice', () => {
  it('opens the sheet for a plan card is open for and runs the manual request for one it is not', async () => {
    answerPlanMethods(planMethods({ 'plan-1': { amount_minor: 1499, currency: 'usd' } }));
    await openPage(PASSPORT);
    expect(mocks.getCardMethods).toHaveBeenCalledWith('ai_plan', USER_ID);
    await click(buttonsLabelled(en.aiPlanSubscribeButton)[0]);
    expect(dialog()?.getAttribute('aria-label')).toBe(`Passport · ${formatPrice(1499, 'usd')}`);
    expect(mocks.requestSubscription).not.toHaveBeenCalled();
    await click(inSheet(en.payMethodManualTitle));
    await flush();
    expect(mocks.requestSubscription).toHaveBeenCalledWith('plan-1', 1);
    expect(dialog()).toBeNull();
  });

  it('runs the manual request straight away for a plan card is not open for', async () => {
    answerPlanMethods(planMethods({ 'plan-1': { amount_minor: 1499, currency: 'usd' } }));
    await openPage(VISA);
    await click(buttonsLabelled(en.aiPlanSubscribeButton)[0]);
    expect(mocks.requestSubscription).toHaveBeenCalledWith('plan-2', 1);
    expect(dialog()).toBeNull();
  });

  it('says nothing about replacing a plan when the member has none', async () => {
    answerPlanMethods(planMethods({ 'plan-2': { amount_minor: 7499, currency: 'usd' } }));
    await openPage(VISA);
    await click(buttonsLabelled(en.aiPlanSubscribeButton)[0]);
    expect(dialog()).not.toBeNull();
    expect(dialog()?.textContent).not.toContain(en.payPlanReplaceNote);
  });

  it.each(['en', 'pt', 'es', 'fr'] as const)('in %s, before he commits, the sheet says the card renews by itself at the plan price and period, and the transfer does not', async (language) => {
    mocks.language = language;
    answerPlanMethods(planMethods({ 'plan-2': { amount_minor: 7499, currency: 'usd' } }));
    await openPage(VISA);
    const dictionary = DICTIONARIES[language];
    await click(buttonsLabelled(dictionary.aiPlanSubscribeButton)[0]);
    const price = `${formatPrice(7499, 'usd')}${dictionary.aiBillingIntervalQuarterly}`;
    const cardOption = inSheet(dictionary.payMethodCardTitle);
    const manualOption = inSheet(dictionary.payMethodManualTitle);
    expect(cardOption.textContent).toContain(dictionary.payPlanCardTerms.replace('{price}', price));
    expect(manualOption.textContent).toContain(dictionary.payPlanManualTerms);
    // The card is charged in US dollars, named in the member's language, and the bank transfer says nothing of it.
    expect(cardOption.textContent).toContain(dictionary.payCardChargeNote.replace('{currency}', new Intl.NumberFormat(localeTag(language), { style: 'currency', currency: 'USD', currencyDisplay: 'name' }).formatToParts(2).find((part) => part.type === 'currency')?.value ?? 'USD'));
    expect(manualOption.textContent).not.toContain(dictionary.payCardChargeNote.slice(0, 8));
  });

  it('shows no renewal sentence for a pack, which is paid once', async () => {
    mocks.getCardMethods.mockResolvedValue(methods({ 'pack-1': { amount_minor: 499, currency: 'usd' } }));
    await openPage();
    await openSection(en.buyCredits);
    await click(packButtons()[0]);
    expect(dialog()?.textContent).not.toContain(en.payPlanCardTerms.slice(0, 20));
    expect(dialog()?.textContent).not.toContain(en.payPlanManualTerms);
    expect(dialog()?.textContent).toContain('US dollars');
  });

  it('warns that the current plan is replaced when the member has one', async () => {
    mocks.getMyUsageStatus.mockResolvedValue(usageWithActivePlan('plan-1'));
    answerPlanMethods(planMethods({ 'plan-2': { amount_minor: 7499, currency: 'usd' } }));
    await openPage(VISA);
    await click(buttonsLabelled(en.aiPlanSubscribeButton)[0]);
    expect(dialog()?.textContent).toContain(en.payPlanReplaceNote);
  });
});

describe('a plan paid by card', () => {
  const cardPlan = (cancelAtPeriodEnd: boolean) => planMethods({}, { card_active: true, plan_id: 'plan-1', current_period_end: PERIOD_END, cancel_at_period_end: cancelAtPeriodEnd });
  const endDate = new Date(PERIOD_END).toLocaleDateString('en-GB');

  beforeEach(() => {
    mocks.getMyUsageStatus.mockResolvedValue(usageWithActivePlan('plan-1'));
  });

  it('says the plan renews by card until the end date, and offers its cancel', async () => {
    answerPlanMethods(cardPlan(false));
    await openPage(PASSPORT);
    const text = document.body.textContent ?? '';
    expect(text).toContain(en.payCardActiveNotice);
    // A plan that renews says when it renews, never "Ends at" in the line below "renews automatically".
    expect(text).toContain(en.payRenewsOn.replace('{date}', endDate));
    expect(text).not.toContain(`${en.aiRenewsOrEndsAt}:`);
    expect(buttonsLabelled(en.payCancelSubscription)).toHaveLength(1);
    expect(buttonsLabelled(en.aiPlanCurrentBadge)).toHaveLength(1);
  });

  it('hides the manual Subscribe button on every other plan and says why, and how to switch', async () => {
    answerPlanMethods(cardPlan(false));
    await openPage(VISA);
    expect(buttonsLabelled(en.aiPlanSubscribeButton)).toHaveLength(0);
    expect(buttonsLabelled(en.payCancelSubscription)).toHaveLength(0);
    expect(document.body.textContent ?? '').not.toContain(en.payCardActiveNotice);
    expect(document.body.textContent).toContain(en.payCardOtherPlanActive.replace('{date}', endDate));
  });

  it('on another plan, a renewal already cancelled says when the card plan ends instead', async () => {
    answerPlanMethods(cardPlan(true));
    await openPage(VISA);
    expect(buttonsLabelled(en.aiPlanSubscribeButton)).toHaveLength(0);
    expect(document.body.textContent).toContain(en.payCardOtherPlanEnding.replace('{date}', endDate));
    expect(document.body.textContent).not.toContain(en.payCardOtherPlanActive.replace('{date}', endDate));
  });

  it('keeps focus with the member through the cancel steps instead of dropping it to the page', async () => {
    mocks.cancelCardSubscription.mockRejectedValue(new PaymentRequestError('provider_unavailable'));
    answerPlanMethods(cardPlan(false));
    await openPage(PASSPORT);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    // The question is what a screen reader reads next.
    expect(document.activeElement?.textContent).toBe(en.payCancelConfirm.replace('{date}', endDate));
    await click(buttonsLabelled(en.cancel)[0]);
    expect(document.activeElement?.textContent).toBe(en.payCancelSubscription);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    await flush();
    // A failed cancel returns to the first button, with the red sentence beside it.
    expect(document.activeElement).toBe(buttonsLabelled(en.payCancelSubscription)[0]);
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(en.payCancelFailed);
  });

  it('cancels the renewal only after the member confirms, with the end date in the question', async () => {
    mocks.cancelCardSubscription.mockResolvedValue({ ok: true, cancel_at_period_end: true, current_period_end: PERIOD_END });
    answerPlanMethods(cardPlan(false));
    await openPage(PASSPORT);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    expect(mocks.cancelCardSubscription).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(en.payCancelConfirm.replace('{date}', endDate));

    answerPlanMethods(cardPlan(true));
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    await flush();
    expect(mocks.cancelCardSubscription).toHaveBeenCalledWith(USER_ID);
    expect(toasts('info')).toContain(en.payCancelDone.replace('{date}', endDate));
    // The methods are read again: the page now says it will not renew and offers no second cancel.
    expect(document.body.textContent).toContain(en.payCancelledNotice.replace('{date}', endDate));
    expect(buttonsLabelled(en.payCancelSubscription)).toHaveLength(0);
  });

  it('can be taken back from the confirmation without cancelling', async () => {
    answerPlanMethods(cardPlan(false));
    await openPage(PASSPORT);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    await click(buttonsLabelled(en.cancel)[0]);
    expect(mocks.cancelCardSubscription).not.toHaveBeenCalled();
    expect(buttonsLabelled(en.payCancelSubscription)).toHaveLength(1);
    expect(document.body.textContent).not.toContain(en.payCancelConfirm.replace('{date}', endDate));
  });

  it('a failed cancel is red text with no fill, and the member can try again', async () => {
    mocks.cancelCardSubscription.mockRejectedValue(new PaymentRequestError('provider_unavailable'));
    answerPlanMethods(cardPlan(false));
    await openPage(PASSPORT);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    await click(buttonsLabelled(en.payCancelSubscription)[0]);
    await flush();
    const alert = document.body.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(en.payCancelFailed);
    expect(alert?.className).toContain('text-error');
    expect(alert?.className).not.toMatch(/\bbg-/);
    expect(buttonsLabelled(en.payCancelSubscription)).toHaveLength(1);
  });
});

describe('the manual subscription request while a card plan is active', () => {
  it('words the database token in the member\'s language and never shows it', async () => {
    mocks.requestSubscription.mockRejectedValue(new Error('already_subscribed_by_card'));
    await openPage(PASSPORT);
    await click(buttonsLabelled(en.aiPlanSubscribeButton)[0]);
    await flush();
    expect(toasts('error')).toEqual([en.payAlreadySubscribedByCard]);
  });

  it('keeps today\'s behaviour for every other refusal', async () => {
    mocks.requestSubscription.mockRejectedValue(new Error('Já existe um pedido pendente.'));
    await openPage(PASSPORT);
    await click(buttonsLabelled(en.aiPlanSubscribeButton)[0]);
    await flush();
    expect(toasts('error')).toEqual(['Já existe um pedido pendente.']);
  });
});

describe('coming back from the hosted checkout', () => {
  const comeBack = (query = `payment=return&checkout=${CHECKOUT_ID}`) => window.history.replaceState(null, '', `/credits?${query}`);
  const returnCard = () => document.body.querySelector<HTMLElement>('[data-state]');

  it('shows success only once the server confirms it, then reloads the page once and cleans the address', async () => {
    comeBack();
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    let finish!: (answer: ConfirmResponse) => void;
    mocks.confirmCardCheckout.mockReturnValue(new Promise<ConfirmResponse>((resolve) => { finish = resolve; }));
    await openPage();
    expect(mocks.navigate).toHaveBeenCalledWith('/credits', { replace: true });
    // The query string alone proves nothing: while the server has not answered, the page is "confirming".
    expect(returnCard()?.getAttribute('data-state')).toBe('processing');
    expect(returnCard()?.textContent).toContain(en.payProcessingBody);
    expect(toasts('success')).toEqual([]);
    expect(readPendingCheckout()).not.toBeNull();

    await act(async () => finish(confirmed('completed')));
    await flush();
    expect(mocks.confirmCardCheckout).toHaveBeenCalledWith(CHECKOUT_ID, USER_ID);
    expect(toasts('success')).toEqual([en.paySuccessPack]);
    expect(returnCard()).toBeNull();
    expect(readPendingCheckout()).toBeNull();
    expect(mocks.getWallet).toHaveBeenCalledTimes(2);
  });

  it('says the plan is active when a plan was paid', async () => {
    comeBack();
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('completed', { purpose: 'ai_plan' }));
    await openPage();
    expect(toasts('success')).toEqual([en.aiSubscriptionCheckoutSuccess]);
  });

  it('tells a member whose bank-transfer request was cancelled by this payment', async () => {
    comeBack();
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('completed', { superseded_request: true }));
    await openPage();
    expect(toasts('success')).toEqual([en.paySuccessPack]);
    expect(returnCard()?.textContent).toContain(en.paySupersededNote);
  });

  it('after the last attempt without an answer it says it is still confirming, calmly, and does not ask again on a reload', async () => {
    comeBack();
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('processing'));
    await openPage();
    expect(mocks.confirmCardCheckout).toHaveBeenCalledTimes(3);
    expect(returnCard()?.getAttribute('data-state')).toBe('stillConfirming');
    expect(returnCard()?.textContent).toContain(en.payProcessingStill);
    expect(returnCard()?.className).not.toContain('error');
    expect(toasts('success')).toEqual([]);
    expect(toasts('error')).toEqual([]);
    // The sweeper finishes a paid checkout unattended; a reload must not repeat the six asks.
    expect(readPendingCheckout()).toBeNull();
    // The page keeps working while it waits.
    expect(document.body.querySelectorAll('nav button').length).toBeGreaterThan(0);
  });

  it.each([
    ['en', /If you completed the payment/],
    ['pt', /Se concluíste o pagamento/],
    ['es', /Si completaste el pago/],
    ['fr', /Si vous avez terminé le paiement/],
  ] as const)('the "still confirming" sentence in %s is conditional on having paid', (language, condition) => {
    expect(DICTIONARIES[language].payProcessingStill).toMatch(condition);
    expect(DICTIONARIES[language].aiSubscriptionCheckoutCancelled).not.toMatch(/nothing was charged|nada foi cobrado|no se cobró nada|rien n'a été débité/i);
  });

  describe('a stored checkout found without the return link (Back from the hosted page, a reload)', () => {
    it('asks the server once, shows nothing while the payment is open, and forgets it', async () => {
      rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
      mocks.confirmCardCheckout.mockResolvedValue(confirmed('processing'));
      await openPage();
      expect(mocks.confirmCardCheckout).toHaveBeenCalledTimes(1);
      expect(returnCard()).toBeNull();
      const text = document.body.textContent ?? '';
      expect(text).not.toContain(en.payProcessingStill);
      expect(text).not.toContain(en.payProcessingBody);
      expect(toasts('success')).toEqual([]);
      expect(readPendingCheckout()).toBeNull();

      // A reload of the same page (the entry is gone) asks nothing more.
      act(() => root.unmount());
      root = createRoot(host);
      await openPage();
      expect(mocks.confirmCardCheckout).toHaveBeenCalledTimes(1);
    });

    it('is the whole flow for a member who opens the card checkout, abandons it and presses Back without the cache', async () => {
      mocks.getCardMethods.mockResolvedValue(methods({ 'pack-1': { amount_minor: 499, currency: 'usd' } }));
      mocks.confirmCardCheckout.mockResolvedValue(confirmed('processing'));
      await openPage();
      await openSection(en.buyCredits);
      await click(packButtons()[0]);
      await click(inSheet(en.payMethodCardTitle));
      await flush();
      expect(mocks.navigateToCheckout).toHaveBeenCalledTimes(1);

      // Back from the hosted page reloads /credits with no query string.
      act(() => root.unmount());
      root = createRoot(host);
      await openPage();
      expect(returnCard()).toBeNull();
      expect(document.body.textContent ?? '').not.toContain(en.payProcessingStill);
    });

    it('still tells a member whose payment the server already knows', async () => {
      rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
      mocks.confirmCardCheckout.mockResolvedValue(confirmed('expired'));
      await openPage();
      expect(returnCard()?.getAttribute('data-state')).toBe('expired');
    });
  });

  it.each([
    ['expired', 'payExpiredState'],
    ['closed', 'payClosedState'],
    ['review', 'payReviewBody'],
  ] as const)('%s is information, not alarm, and ends the pending entry', async (state, key) => {
    comeBack();
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    mocks.confirmCardCheckout.mockResolvedValue(confirmed(state));
    await openPage();
    expect(returnCard()?.getAttribute('data-state')).toBe(state);
    expect(returnCard()?.textContent).toContain(en[key]);
    expect(returnCard()?.getAttribute('role')).toBe('status');
    expect(returnCard()?.className).not.toContain('error');
    expect(readPendingCheckout()).toBeNull();
  });

  it('a failed payment is red text and border with no fill', async () => {
    comeBack();
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('failed', { failure_code: 'card_declined' }));
    await openPage();
    const card = returnCard();
    expect(card?.getAttribute('role')).toBe('alert');
    expect(card?.textContent).toContain(en.payFailedState);
    expect(card?.className).toContain('border-error');
    expect(card?.className).not.toMatch(/\bbg-error|bg-red/);
    expect(card?.querySelector('p.text-error')?.textContent).toBe(en.payFailedState);
  });

  it('a payment under review offers the support conversation', async () => {
    comeBack();
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('review'));
    await openPage();
    await click(buttonsLabelled(en.contactSupport)[0]);
    expect(mocks.openMessages).toHaveBeenCalledWith(mocks.navigate, '/messages?type=admin');
  });

  it('a checkout the server does not know leaves nothing on the screen or in storage', async () => {
    comeBack();
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    mocks.confirmCardCheckout.mockRejectedValue(new PaymentRequestError('not_found'));
    await openPage();
    expect(mocks.confirmCardCheckout).toHaveBeenCalledTimes(1);
    expect(returnCard()).toBeNull();
    expect(readPendingCheckout()).toBeNull();
    expect(toasts('error')).toEqual([]);
  });

  it('a cancelled payment is one calm toast that claims nothing about money, after one ask of the server', async () => {
    comeBack(`payment=cancelled&checkout=${CHECKOUT_ID}`);
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('processing'));
    await openPage();
    expect(toasts('info')).toEqual([en.aiSubscriptionCheckoutCancelled]);
    expect(en.aiSubscriptionCheckoutCancelled).toContain('If you did pay');
    expect(mocks.confirmCardCheckout).toHaveBeenCalledTimes(1);
    expect(readPendingCheckout()).toBeNull();
    expect(returnCard()).toBeNull();
  });

  it('a cancel link for a checkout the server shows as paid is a success, not a cancellation', async () => {
    comeBack(`payment=cancelled&checkout=${CHECKOUT_ID}`);
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('completed'));
    await openPage();
    expect(toasts('success')).toEqual([en.paySuccessPack]);
    expect(toasts('info')).toEqual([]);
    expect(readPendingCheckout()).toBeNull();
  });

  it('a cancel link whose checkout the server cannot be asked about is still only a calm toast', async () => {
    comeBack(`payment=cancelled&checkout=${CHECKOUT_ID}`);
    mocks.confirmCardCheckout.mockRejectedValue(new PaymentRequestError('provider_unavailable'));
    await openPage();
    expect(toasts('info')).toEqual([en.aiSubscriptionCheckoutCancelled]);
    expect(returnCard()).toBeNull();
  });

  it('resumes the stored checkout when a sign-in dropped the address', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'ai_plan' });
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('completed', { purpose: 'ai_plan' }));
    await openPage();
    expect(mocks.confirmCardCheckout).toHaveBeenCalledWith(CHECKOUT_ID, USER_ID);
    expect(toasts('success')).toEqual([en.aiSubscriptionCheckoutSuccess]);
  });

  it('does not resume a stored checkout older than half an hour', async () => {
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' }, Date.now() - 31 * 60 * 1000);
    await openPage();
    expect(mocks.confirmCardCheckout).not.toHaveBeenCalled();
    expect(returnCard()).toBeNull();
  });

  it('ignores an address that does not carry one of our checkout ids', async () => {
    comeBack('payment=return&checkout=not-a-uuid');
    await openPage();
    expect(mocks.confirmCardCheckout).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(returnCard()).toBeNull();
  });
});

describe('in the native app (nothing is sold there: the stores\' rule for digital goods)', () => {
  const returnAddress = `/credits?payment=return&checkout=${CHECKOUT_ID}`;
  beforeEach(() => installNativeBridge({ platform: 'ios', appVersion: '1.0.0' } as unknown as NativeBridge));
  afterEach(() => resetNativeBridge());

  it('settles no payment its address names: nothing is confirmed, announced or asked, and the address is left alone', async () => {
    window.history.replaceState(null, '', returnAddress);
    rememberPendingCheckout({ checkoutId: CHECKOUT_ID, purpose: 'credit_pack' });
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('completed'));
    await openPage();
    expect(mocks.confirmCardCheckout).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.addToast).not.toHaveBeenCalled();
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-state]')).toBeNull();
    expect(document.body.querySelectorAll('nav button').length).toBeGreaterThan(0);
  });

  it('is the very same address that the web settles (the control of the test above)', async () => {
    resetNativeBridge();
    window.history.replaceState(null, '', returnAddress);
    mocks.confirmCardCheckout.mockResolvedValue(confirmed('completed'));
    await openPage();
    expect(mocks.confirmCardCheckout).toHaveBeenCalledWith(CHECKOUT_ID, USER_ID);
  });

  it.each([
    ['the credit packs', '/credits?section=credits'],
    ['the plans', '/credits?section=plans'],
    ['a plan', PASSPORT],
  ])('lands on the list from the link to %s: no card question, no sale, no sheet', async (_name, entry) => {
    await openPage(entry);
    expect(mocks.getCardMethods).not.toHaveBeenCalled();
    expect(packButtons()).toHaveLength(0);
    expect(buttonsLabelled(en.aiPlanSubscribeButton)).toHaveLength(0);
    expect(dialog()).toBeNull();
    expect(mocks.requestCreditPurchase).not.toHaveBeenCalled();
    expect(mocks.requestSubscription).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(en.buyCredits);
    expect(document.body.querySelectorAll('nav button').length).toBeGreaterThan(0);
  });
});

describe('the page stays quiet and cheap', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/pages/CreditsPage.tsx'), 'utf8');

  it('has no polling and no refetch on focus', () => {
    expect(source).not.toMatch(/refetchInterval|refetchOnWindowFocus/);
  });

  it('names no payment processor and adds no direct database call', () => {
    expect(source).not.toMatch(/stripe/i);
    expect(source).not.toMatch(/supabase\s*\.\s*(from|rpc)\s*\(/);
  });
});

