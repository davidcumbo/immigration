// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  declinePanfiloRequest: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/bookings', () => ({ invalidateScheduling: harness.invalidateScheduling }));
vi.mock('../../lib/panfiloHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloHub')>()),
  declinePanfiloRequest: harness.declinePanfiloRequest,
}));
vi.mock('../ui/Modal', async () => {
  const React = await import('react');
  return {
    Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) =>
      React.createElement('section', { role: 'dialog', 'aria-label': title }, children, React.createElement('footer', null, footer)),
  };
});

import { PanfiloDeclineDialog } from './PanfiloDeclineDialog';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onClose = vi.fn();

function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  act(() => root!.render(React.createElement(QueryClientProvider, { client },
    React.createElement(PanfiloDeclineDialog, { recipientId: 'r1', onClose }))));
}

const buttonWith = (text: string) => {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === text);
  if (!button) throw new Error(`no button ${text}`);
  return button;
};
const radios = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  harness.declinePanfiloRequest.mockReset();
  harness.invalidateScheduling.mockClear();
  harness.addToast.mockReset();
  onClose.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('declining a Panfilo.ai request', () => {
  it('offers the five reasons as chips, nothing to type, and waits for one before it can be sent', () => {
    render();
    expect(radios().map((radio) => radio.textContent)).toEqual([
      'panfiloDeclineNotMyArea', 'panfiloDeclineNoAvailability', 'panfiloDeclineNeedMoreInfo', 'panfiloDeclineInappropriate', 'panfiloDeclineOther',
    ]);
    expect(host!.querySelector('textarea, input[type="text"]')).toBeNull();
    expect(host!.textContent).toContain('panfiloDeclineConsequence');
    expect(buttonWith('panfiloDeclineConfirm').disabled).toBe(true);
  });

  it('brings the dashboard\'s tokens into the platform dialog: its content and its buttons', () => {
    render();
    // The dialog is drawn outside the page, so each part carries `.dash` for the kit's variables.
    expect(host!.querySelector('.dash.hubd-dialog .ui-chips')).not.toBeNull();
    expect(host!.querySelector('.dash.hubd-dialog .dash-row.dash-switch button[role="switch"]')).not.toBeNull();
    const footer = host!.querySelector('footer');
    expect(footer?.querySelector('.dash.hubd-scope')).not.toBeNull();
    expect(Array.from(footer?.querySelectorAll('.dash-btn') ?? []).map((button) => button.textContent)).toEqual(['cancel', 'panfiloDeclineConfirm']);
    expect(footer?.querySelector('.dash-btn--ink')?.textContent).toBe('panfiloDeclineConfirm');
  });

  it('sends the reason code and the block choice, then refreshes the schedule and says so', async () => {
    harness.declinePanfiloRequest.mockResolvedValue({ status: 'declined' });
    render();
    await click(radios()[1]);
    await click(host!.querySelector<HTMLButtonElement>('button[role="switch"]')!);
    expect(buttonWith('panfiloDeclineConfirm').disabled).toBe(false);
    await click(buttonWith('panfiloDeclineConfirm'));
    expect(harness.declinePanfiloRequest).toHaveBeenCalledWith('r1', 'no_availability', true);
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(1);
    expect(harness.addToast).toHaveBeenCalledWith('panfiloDeclined', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not block the member unless asked', async () => {
    harness.declinePanfiloRequest.mockResolvedValue({ status: 'declined' });
    render();
    await click(radios()[0]);
    await click(buttonWith('panfiloDeclineConfirm'));
    expect(harness.declinePanfiloRequest).toHaveBeenCalledWith('r1', 'not_my_area', false);
  });

  it('writes a refusal in red, as an alert, and stays open', async () => {
    harness.declinePanfiloRequest.mockRejectedValue({ code: '409', hint: 'panfilo_request_closed', details: null, message: 'x' });
    render();
    await click(radios()[0]);
    await click(buttonWith('panfiloDeclineConfirm'));
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('panfiloErrorRequestClosed');
    expect(alert?.className).toContain('text-error');
    expect(onClose).not.toHaveBeenCalled();
    expect(harness.addToast).not.toHaveBeenCalled();
  });
});
