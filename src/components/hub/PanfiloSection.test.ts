// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../lib/i18n/locales/en';
import es from '../../lib/i18n/locales/es';
import fr from '../../lib/i18n/locales/fr';
import pt from '../../lib/i18n/locales/pt';
import type { PanfiloMode } from '../../lib/panfiloMode';
import type { PanfiloInboxPage } from '../../lib/panfiloHub';

const harness = vi.hoisted(() => ({
  fetchPanfiloMode: vi.fn(),
  savePanfiloMode: vi.fn(),
  fetchPanfiloInbox: vi.fn(),
  declineOpenPanfiloRequests: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

/** Copy the assertions read: every other key comes back as its own name, so a filled slot is visible. */
const COPY: Record<string, string> = vi.hoisted(() => ({
  panfiloPausedBody: 'paused until {date}',
  panfiloModeOffDeclineOpenOne: 'decline the open request too, and withdraw a proposal sent?',
  panfiloModeOffDeclineOpenMany: 'decline the {n} open requests too, and withdraw the proposals sent?',
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'en' }),
}));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/bookings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/bookings')>()),
  invalidateScheduling: harness.invalidateScheduling,
}));
vi.mock('../../lib/panfiloMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloMode')>()),
  fetchPanfiloMode: harness.fetchPanfiloMode,
  savePanfiloMode: harness.savePanfiloMode,
}));
vi.mock('../../lib/panfiloHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloHub')>()),
  fetchPanfiloInbox: harness.fetchPanfiloInbox,
  declineOpenPanfiloRequests: harness.declineOpenPanfiloRequests,
}));
// The dialog's own motion is covered by ConfirmDialog.test.ts; here it is a plain block with its message and buttons.
vi.mock('../ui/ConfirmDialog', async () => {
  const React = await import('react');
  return {
    ConfirmDialog: (props: { open: boolean; message: string; confirmLabel: string; cancelLabel?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void }) =>
      props.open ? React.createElement('div', { role: 'alertdialog' },
        React.createElement('p', null, props.message),
        React.createElement('button', { type: 'button', disabled: props.busy, onClick: props.onConfirm }, props.confirmLabel),
        React.createElement('button', { type: 'button', disabled: props.busy, onClick: props.onCancel, 'data-label': props.cancelLabel }, 'dialog-cancel')) : null,
  };
});

import PanfiloSection from './PanfiloSection';

/** An inbox page with nothing but its counts: what the section needs from it. */
function inbox(open: number, answered = 0): PanfiloInboxPage {
  return { items: [], nextCursor: null, counts: { new: open, answered }, capacity: { used: open + answered, max: 5 } };
}

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function mode(overrides: Partial<PanfiloMode> = {}): PanfiloMode {
  return {
    enabled: true,
    acceptsConsultations: true,
    acceptsDocumentReviews: true,
    weeklyCapacity: 5,
    pausedThrough: null,
    today: '2026-10-29',
    updatedAt: null,
    readiness: 'ready',
    verified: true,
    requestsOpen: false,
    limits: { weeklyCapacityMin: 1, weeklyCapacityMax: 20, pauseMaxDays: 90 },
    ...overrides,
  };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onDirtyChange = vi.fn();
const onNavigate = vi.fn();

// Where the router stands: the section moves through the Hub, never on its own.
const seen = { href: '' };
function Probe() {
  const location = useLocation();
  seen.href = location.pathname + location.search;
  return null;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderSection() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, null,
        React.createElement(PanfiloSection, { onDirtyChange, onNavigate }),
        React.createElement(Probe))));
  });
  // The inbox is read once the state has answered: two reads, settled in turn.
  for (let turn = 0; turn < 4; turn += 1) await settle();
}

const text = () => host!.textContent ?? '';
const switchOf = (label: string) => {
  const node = host!.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${label}"]`);
  if (!node) throw new Error(`no switch ${label}`);
  return node;
};
const buttonLabels = () => Array.from(host!.querySelectorAll('button')).map((button) => button.textContent?.trim());
const buttonWith = (label: string) => {
  const node = Array.from(host!.querySelectorAll('button')).find((button) => button.textContent?.trim() === label);
  if (!node) throw new Error(`no button ${label}`);
  return node;
};
const fieldOf = (labelKey: string) => {
  const label = Array.from(host!.querySelectorAll('label')).find((node) => node.textContent?.includes(labelKey));
  const control = label?.querySelector<HTMLInputElement>('input');
  if (!control) throw new Error(`no field labelled ${labelKey}`);
  return control;
};
async function setValue(control: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
  await settle();
}

beforeEach(() => {
  harness.fetchPanfiloMode.mockReset();
  harness.savePanfiloMode.mockReset();
  harness.fetchPanfiloInbox.mockReset();
  harness.declineOpenPanfiloRequests.mockReset();
  harness.invalidateScheduling.mockClear();
  harness.fetchPanfiloInbox.mockResolvedValue(inbox(0));
  onDirtyChange.mockReset();
  onNavigate.mockReset();
  seen.href = '';
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('Hub › Panfilo.ai', () => {
  it('says what the server says about the page, and where requests appear', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloReadyBody');
    expect(text()).toContain('panfiloInboxTabNew');
    expect(text()).toContain('panfiloInboxEmptyTitle');
    // The platform has not opened requests yet: the empty inbox says so.
    expect(text()).toContain('panfiloInboxEmptyDesc');
    expect(buttonLabels()).not.toContain('verifyRequest');
    expect(buttonLabels()).not.toContain('agendaSetupAction');
    expect(switchOf('panfiloModeTitle').getAttribute('aria-checked')).toBe('true');
  });

  it('tells an unverified page the mode is for verified specialists, and sends it to ask for the seal', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'unverified', verified: false }));
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloUnverifiedBody');
    expect(buttonLabels()).not.toContain('agendaSetupAction');
    // No request reaches it, so no inbox is read or promised.
    expect(text()).not.toContain('panfiloInboxTabNew');
    expect(harness.fetchPanfiloInbox).not.toHaveBeenCalled();
    // Its choices are still its own to make, for the day it is verified.
    expect(switchOf('panfiloModeTitle').disabled).toBe(false);
    await click(buttonWith('verifyRequest'));
    expect(onNavigate).toHaveBeenCalledWith('mypage');
  });

  it('sends a page with no schedule to the schedule, and still shows what it already received', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'no_schedule' }));
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloNoScheduleBody');
    expect(buttonLabels()).not.toContain('verifyRequest');
    expect(text()).toContain('panfiloInboxTabNew');
    await click(buttonWith('agendaSetupAction'));
    expect(onNavigate).toHaveBeenCalledWith('availability');
  });

  it('shows no inbox to a page that cannot take bookings', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'unavailable' }));
    await renderSection();
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloUnavailableBody');
    expect(text()).not.toContain('panfiloInboxTabNew');
    expect(harness.fetchPanfiloInbox).not.toHaveBeenCalled();
  });

  it('leaves for My Page through the Hub, so an unsaved draft is asked about first', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'unverified', verified: false }));
    await renderSection();
    await setValue(fieldOf('panfiloCapacityLabel'), '7');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await click(buttonWith('verifyRequest'));
    expect(onNavigate).toHaveBeenCalledWith('mypage');
    expect(seen.href).toBe('/'); // the section itself moved nothing
    expect(harness.savePanfiloMode).not.toHaveBeenCalled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true); // not reset: the Hub decides
    expect(fieldOf('panfiloCapacityLabel').value).toBe('7');
  });

  it('switches off at once with only that setting, shows what the server answered, and keeps the inbox', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.savePanfiloMode.mockResolvedValue(mode({ enabled: false, readiness: 'off' }));
    await renderSection();
    await click(switchOf('panfiloModeTitle'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ enabled: false });
    expect(switchOf('panfiloModeTitle').getAttribute('aria-checked')).toBe('false');
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloOffBody');
    // A request already received stays answerable; with none open, nothing is offered.
    expect(text()).toContain('panfiloInboxTabNew');
    expect(host!.querySelector('[role="alertdialog"]')).toBeNull();
    expect(harness.declineOpenPanfiloRequests).not.toHaveBeenCalled();
  });

  it('after switching off with requests open, offers to decline them all — a second call, only on confirmation', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.fetchPanfiloInbox.mockResolvedValue(inbox(2));
    harness.savePanfiloMode.mockResolvedValue(mode({ enabled: false, readiness: 'off' }));
    harness.declineOpenPanfiloRequests.mockResolvedValue(2);
    await renderSection();
    expect(text()).toContain('panfiloInboxTabNew2');
    await click(switchOf('panfiloModeTitle'));
    const dialog = host!.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain('decline the 2 open requests too, and withdraw the proposals sent?');
    expect(buttonWith('dialog-cancel').getAttribute('data-label')).toBe('panfiloModeOffKeepOpen');
    expect(harness.declineOpenPanfiloRequests).not.toHaveBeenCalled();
    await click(buttonWith('panfiloModeOffDeclineAll'));
    expect(harness.declineOpenPanfiloRequests).toHaveBeenCalledTimes(1);
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(1);
    expect(host!.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('counts the answered requests too: declining all also withdraws the proposals already sent', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.fetchPanfiloInbox.mockResolvedValue(inbox(0, 2));
    harness.savePanfiloMode.mockResolvedValue(mode({ enabled: false, readiness: 'off' }));
    harness.declineOpenPanfiloRequests.mockResolvedValue(2);
    await renderSection();
    await click(switchOf('panfiloModeTitle'));
    const dialog = host!.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('decline the 2 open requests too, and withdraw the proposals sent?');
    await click(buttonWith('panfiloModeOffDeclineAll'));
    expect(harness.declineOpenPanfiloRequests).toHaveBeenCalledTimes(1);
  });

  it('asks about a single request in the singular, whether it waits for an answer or was answered', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.savePanfiloMode.mockResolvedValue(mode({ enabled: false, readiness: 'off' }));
    for (const [open, answered] of [[1, 0], [0, 1]]) {
      harness.fetchPanfiloInbox.mockResolvedValue(inbox(open, answered));
      await renderSection();
      await click(switchOf('panfiloModeTitle'));
      expect(host!.querySelector('[role="alertdialog"] p')?.textContent).toBe('decline the open request too, and withdraw a proposal sent?');
      // One request is declined with "Recusar", not "Recusar todos", and kept with "Keep it open", not "them".
      expect(buttonWith('panfiloRequestDecline')).toBeTruthy();
      expect(buttonWith('dialog-cancel').getAttribute('data-label')).toBe('panfiloModeOffKeepOpenOne');
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it('words the question in every language for one and for many, and says the proposals already sent are withdrawn', () => {
    for (const [language, words] of Object.entries({ pt, en, fr, es })) {
      expect(words.panfiloModeOffDeclineOpenOne, language).not.toContain('{');
      expect(words.panfiloModeOffDeclineOpenMany, language).toContain('{n}');
      expect(words.panfiloModeOffDeclineOpen, language).toBeUndefined();
    }
    for (const [words, withdraw] of [[pt, 'retirar'], [en, 'withdraw'], [fr, 'retirer'], [es, 'retirar']] as const) {
      expect(words.panfiloModeOffDeclineOpenOne).toContain(withdraw);
      expect(words.panfiloModeOffDeclineOpenMany).toContain(withdraw);
    }
  });

  it('keeps the open requests answerable when the offer is declined, and says in red when declining them fails', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.fetchPanfiloInbox.mockResolvedValue(inbox(1));
    harness.savePanfiloMode.mockResolvedValue(mode({ enabled: false, readiness: 'off' }));
    await renderSection();
    await click(switchOf('panfiloModeTitle'));
    await click(buttonWith('dialog-cancel'));
    expect(host!.querySelector('[role="alertdialog"]')).toBeNull();
    expect(harness.declineOpenPanfiloRequests).not.toHaveBeenCalled();

    // Switching on and off again offers it again; a refusal of the second call is red, under the section.
    harness.savePanfiloMode.mockResolvedValueOnce(mode());
    await click(switchOf('panfiloModeTitle'));
    harness.savePanfiloMode.mockResolvedValueOnce(mode({ enabled: false, readiness: 'off' }));
    harness.declineOpenPanfiloRequests.mockRejectedValue({ code: '53400', message: 'Too many requests.' });
    await click(switchOf('panfiloModeTitle'));
    // One request: "Recusar", not "Recusar todos".
    await click(buttonWith('panfiloRequestDecline'));
    expect(host!.querySelector('[role="alertdialog"]')).toBeNull();
    const alert = Array.from(host!.querySelectorAll('[role="alert"]')).find((node) => node.textContent === 'schedulingRateLimited');
    expect(alert?.className).toContain('text-error');
  });

  it('writes a refusal in red, as an alert, and keeps what the server holds', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ acceptsDocumentReviews: false }));
    harness.savePanfiloMode.mockRejectedValue({ code: '422', hint: 'panfilo_format_required', details: null, message: 'x' });
    await renderSection();
    await click(switchOf('panfiloAcceptsConsultations'));
    const alert = Array.from(host!.querySelectorAll('[role="alert"]')).find((node) => node.textContent === 'panfiloFormatRequired');
    expect(alert?.className).toContain('text-error');
    expect(switchOf('panfiloAcceptsConsultations').getAttribute('aria-checked')).toBe('true');
  });

  it('saves the weekly capacity only within its limits, and reports the unsaved edit', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.savePanfiloMode.mockResolvedValue(mode({ weeklyCapacity: 7 }));
    await renderSection();
    expect(buttonWith('save').disabled).toBe(true);
    await setValue(fieldOf('panfiloCapacityLabel'), '21');
    expect(text()).toContain('panfiloCapacityInvalid');
    expect(buttonWith('save').disabled).toBe(true);
    await setValue(fieldOf('panfiloCapacityLabel'), '7');
    expect(text()).not.toContain('panfiloCapacityInvalid');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await click(buttonWith('save'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ weeklyCapacity: 7 });
    expect(fieldOf('panfiloCapacityLabel').value).toBe('7');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('does not offer to save a leading zero that changes nothing', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    await renderSection();
    await setValue(fieldOf('panfiloCapacityLabel'), '05');
    expect(text()).not.toContain('panfiloCapacityInvalid');
    expect(buttonWith('save').disabled).toBe(true);
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    expect(harness.savePanfiloMode).not.toHaveBeenCalled();
  });

  it('keeps an unsaved capacity and pause edit when a switch is flipped', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.savePanfiloMode.mockResolvedValue(mode({ acceptsDocumentReviews: false }));
    await renderSection();
    await setValue(fieldOf('panfiloCapacityLabel'), '7');
    await setValue(fieldOf('panfiloPauseLabel'), '2026-11-20');
    await click(switchOf('panfiloAcceptsDocumentReviews'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ acceptsDocumentReviews: false });
    expect(switchOf('panfiloAcceptsDocumentReviews').getAttribute('aria-checked')).toBe('false');
    expect(fieldOf('panfiloCapacityLabel').value).toBe('7');
    expect(fieldOf('panfiloPauseLabel').value).toBe('2026-11-20');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(buttonWith('save').disabled).toBe(false);
  });

  it('settles only the draft a save carried: resuming clears the pause draft, not the capacity one', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'paused', pausedThrough: '2026-11-20' }));
    harness.savePanfiloMode.mockResolvedValue(mode());
    await renderSection();
    await setValue(fieldOf('panfiloCapacityLabel'), '7');
    await setValue(fieldOf('panfiloPauseLabel'), '2026-12-01');
    await click(buttonWith('panfiloPauseClear'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ pausedThrough: null });
    expect(fieldOf('panfiloPauseLabel').value).toBe('');
    expect(fieldOf('panfiloCapacityLabel').value).toBe('7');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('says until when a page is paused, and resumes it at once', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'paused', pausedThrough: '2026-11-20' }));
    harness.savePanfiloMode.mockResolvedValue(mode());
    await renderSection();
    const status = host!.querySelector('[role="status"]')?.textContent ?? '';
    expect(status).toMatch(/^paused until /);
    expect(status).toContain('20');
    expect(status).not.toContain('{date}');
    await click(buttonWith('panfiloPauseClear'));
    expect(harness.savePanfiloMode).toHaveBeenCalledWith({ pausedThrough: null });
    expect(host!.querySelector('[role="status"]')?.textContent).toBe('panfiloReadyBody');
  });

  it('bounds the pause by the page\'s own day as the server sent it, counted in days', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode({ today: '2026-02-01' }));
    await renderSection();
    const field = fieldOf('panfiloPauseLabel');
    expect(field.min).toBe('2026-02-01');
    expect(field.max).toBe('2026-05-02'); // 90 calendar days, across the March clock change
    await setValue(field, '2026-05-03');
    expect(text()).toContain('panfiloPauseInvalid');
    expect(buttonWith('save').disabled).toBe(true);
    await setValue(field, '2026-01-31');
    expect(text()).toContain('panfiloPauseInvalid');
    await setValue(field, '2026-05-02');
    expect(text()).not.toContain('panfiloPauseInvalid');
    expect(buttonWith('save').disabled).toBe(false);
    expect(harness.savePanfiloMode).not.toHaveBeenCalled();
  });

  it('locks the draft fields while a save is in flight, so nothing typed meanwhile is lost', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    let answer: (state: PanfiloMode) => void;
    harness.savePanfiloMode.mockReturnValue(new Promise<PanfiloMode>((resolve) => { answer = resolve; }));
    await renderSection();
    await setValue(fieldOf('panfiloCapacityLabel'), '7');
    await click(buttonWith('save'));
    expect(fieldOf('panfiloCapacityLabel').disabled).toBe(true);
    expect(fieldOf('panfiloPauseLabel').disabled).toBe(true);
    await act(async () => { answer(mode({ weeklyCapacity: 7 })); });
    await settle();
    expect(fieldOf('panfiloCapacityLabel').disabled).toBe(false);
    expect(fieldOf('panfiloPauseLabel').disabled).toBe(false);
    expect(fieldOf('panfiloCapacityLabel').value).toBe('7');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('colours the readiness as information: green when requests can arrive, orange when the specialist is needed, grey when it is their own choice', async () => {
    const toneFor = async (overrides: Partial<PanfiloMode>) => {
      harness.fetchPanfiloMode.mockResolvedValue(mode(overrides));
      await renderSection();
      const tile = host!.querySelector('.hubd-status');
      const tone = Array.from(tile?.classList ?? []).find((name) => name.startsWith('hubd-status--'));
      act(() => root?.unmount());
      host?.remove();
      return tone;
    };
    expect(await toneFor({})).toBe('hubd-status--good');
    expect(await toneFor({ readiness: 'unverified', verified: false })).toBe('hubd-status--attention');
    expect(await toneFor({ readiness: 'no_schedule' })).toBe('hubd-status--attention');
    expect(await toneFor({ readiness: 'unavailable' })).toBe('hubd-status--attention');
    expect(await toneFor({ readiness: 'off', enabled: false })).toBe('hubd-status--muted');
    expect(await toneFor({ readiness: 'paused', pausedThrough: '2026-11-20' })).toBe('hubd-status--muted');
  });

  it('puts the requests on top (the owner, 2026-11-01), then the mode and its three switches, then the limits', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    await renderSection();
    expect(host!.querySelector('.dash.dash-page')).not.toBeNull();
    const titles = Array.from(host!.querySelectorAll('.dash-card-title')).map((node) => node.textContent);
    expect(titles).toEqual(['panfiloInboxTitle', 'hubNavPanfilo', 'panfiloLimitsTitle']);
    expect(host!.querySelectorAll('.dash-rows [role="switch"]')).toHaveLength(3);
    // Each switch is announced by its own title, and the row carries the kit's switch colours.
    expect(host!.querySelectorAll('.dash-switch button[role="switch"]')).toHaveLength(3);
  });

  it('keeps the page in that order when there are requests, and starts with the mode when no inbox is offered', async () => {
    harness.fetchPanfiloMode.mockResolvedValue(mode());
    harness.fetchPanfiloInbox.mockResolvedValue({
      ...inbox(1),
      items: [{
        recipientId: 'r1', requestRef: 'P-AAAAAA', status: 'sent', caseType: 'no_listed_service', helpKind: 'consultant', countryCode: 'FR', language: 'fr',
        modeWanted: 'standard', timeWindow: 'flexible', comparison: false, sensitive: false, title: 'Pedido', translatedFrom: null, titleOriginal: null,
        createdAt: '2026-10-30T09:00:00+00:00', answerDueAt: '2026-11-01T09:00:00+00:00', seenAt: null, answeredAt: null, closedAt: null, adj: null, quote: null,
      }],
    });
    await renderSection();
    const cards = Array.from(host!.querySelectorAll<HTMLElement>('.dash-grid > .dash-card'));
    expect(cards.map((card) => card.querySelector('.dash-card-title')?.textContent)).toEqual(['panfiloInboxTitle', 'hubNavPanfilo', 'panfiloLimitsTitle']);
    // The requests are rows of the first card; the mode's switches come after it in the page.
    expect(cards[0].querySelectorAll('button.hubd-request-head')).toHaveLength(1);
    expect(cards[0].querySelector('[role="switch"]')).toBeNull();
    expect(cards[1].querySelectorAll('[role="switch"]')).toHaveLength(3);
    // The entrance follows the page's order: the settings come in after the list.
    const delay = (card: HTMLElement) => Number.parseInt(card.style.animationDelay, 10);
    expect(delay(cards[0])).toBeLessThan(delay(cards[1]));
    act(() => root?.unmount());
    host?.remove();
    // A page that is not verified has no inbox: the mode is first.
    harness.fetchPanfiloMode.mockResolvedValue(mode({ readiness: 'unverified', verified: false }));
    await renderSection();
    expect(Array.from(host!.querySelectorAll('.dash-card-title')).map((node) => node.textContent)).toEqual(['hubNavPanfilo', 'panfiloLimitsTitle']);
    expect(delay(host!.querySelector<HTMLElement>('.dash-grid > .dash-card')!)).toBe(0);
  });

  it('shows placeholders while the state is read, and nothing else', async () => {
    harness.fetchPanfiloMode.mockReturnValue(new Promise(() => undefined));
    await renderSection();
    expect(host!.querySelectorAll('.dash-skeleton').length).toBeGreaterThan(0);
    expect(host!.querySelector('[role="switch"]')).toBeNull();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it('says in red when the state cannot be read', async () => {
    harness.fetchPanfiloMode.mockRejectedValue(new Error('down'));
    await renderSection();
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('hubLoadError');
    expect(alert?.className).toContain('text-error');
  });
});
