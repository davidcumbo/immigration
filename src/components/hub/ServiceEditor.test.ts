// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyServices, ServiceOwner } from '../../lib/serviceCatalog';

const harness = vi.hoisted(() => ({
  saveService: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

/** Copy the assertions read: every other key comes back as its own name. */
const COPY: Record<string, string> = vi.hoisted(() => ({ serviceAdminMessage: 'Mensagem da equipa: {message}' }));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/bookings', () => ({ invalidateScheduling: harness.invalidateScheduling }));
vi.mock('../../lib/serviceCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/serviceCatalog')>()),
  saveService: harness.saveService,
}));
// The dialog's own motion is covered by Modal.test.ts; here a plain section carries the title and footer.
vi.mock('../ui/Modal', async () => {
  const React = await import('react');
  return {
    Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) =>
      React.createElement('section', { role: 'dialog', 'aria-label': title },
        React.createElement('h3', null, title), children, React.createElement('footer', null, footer)),
  };
});

import { ServiceEditor } from './ServiceEditor';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const CURRENCIES: MyServices['currencies'] = [
  { code: 'EUR', name: 'Euro', symbol: '€', minor_units: 2 },
  { code: 'XOF', name: 'Franco CFA', symbol: 'F CFA', minor_units: 0 },
];

function owner(overrides: Partial<ServiceOwner> = {}): ServiceOwner {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Consulta de vistos',
    description: 'Análise do processo',
    includes: [],
    requirements: [],
    excludes: [],
    sessionMinutes: 60,
    turnaroundValue: null,
    turnaroundUnit: null,
    price: 49.9,
    currency: 'EUR',
    confirmation: 'manual',
    videoMode: 'off',
    status: 'active',
    paused: false,
    bookable: true,
    adminMessage: null,
    createdAt: '2026-10-01T10:00:00+00:00',
    updatedAt: '2026-10-02T10:00:00+00:00',
    upcomingCount: 0,
    ...overrides,
  };
}

const MY_SERVICES = (videoAvailable: boolean): MyServices => ({ businessId: 'b1', ready: true, videoAvailable, services: [], currencies: CURRENCIES });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onClose = vi.fn();

function render(service: ServiceOwner | null, videoAvailable = true) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => root!.render(React.createElement(QueryClientProvider, { client },
    React.createElement(ServiceEditor, { service, myServices: MY_SERVICES(videoAvailable), onClose }))));
}

/** The control a field's label wraps (UiField renders the label around its control). */
function fieldOf(labelKey: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const label = Array.from(host!.querySelectorAll('label')).find((node) => node.textContent?.includes(labelKey));
  const control = label?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea');
  if (!control) throw new Error(`no field labelled ${labelKey}`);
  return control;
}

function buttonWith(text: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === text);
  if (!button) throw new Error(`no button ${text}`);
  return button;
}

/** A switch is named by its label, not by text. */
function switchWith(label: string): HTMLButtonElement {
  const control = host!.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${label}"]`);
  if (!control) throw new Error(`no switch ${label}`);
  return control;
}

/** A choice is chosen whichever way the segmented control marks it: a tab, a radio or a pressed chip. */
function isChosen(control: HTMLElement): boolean {
  return ['aria-checked', 'aria-selected', 'aria-pressed'].some((attribute) => control.getAttribute(attribute) === 'true');
}

function setValue(control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function clickAsync(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  harness.saveService.mockReset();
  harness.addToast.mockReset();
  onClose.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('ServiceEditor: a new service', () => {
  it('waits for a title, then creates the service with every field and the server defaults', async () => {
    harness.saveService.mockResolvedValue(owner({ status: 'pending', title: 'Consulta' }));
    render(null);
    expect(buttonWith('save').disabled).toBe(true);

    act(() => setValue(fieldOf('serviceTitle'), 'Consulta'));
    expect(buttonWith('save').disabled).toBe(false);
    await clickAsync(buttonWith('save'));

    expect(harness.saveService).toHaveBeenCalledWith(null, {
      title: 'Consulta',
      description: '',
      includes: [],
      requirements: [],
    excludes: [],
      sessionMinutes: 60,
      turnaroundValue: null,
      turnaroundUnit: null,
      price: 0,
      currency: null,
      confirmation: 'manual',
      videoMode: 'off',
      paused: false,
    });
    // A service that went back to review says so: the same sentence as a first submission.
    expect(harness.addToast).toHaveBeenCalledWith('serviceSubmittedToast', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens empty and quiet: a field says what is wrong only once the specialist has been there', () => {
    render(null);
    expect(host!.textContent).not.toContain('serviceErrorTitle');
    expect(fieldOf('serviceTitle').getAttribute('aria-invalid')).toBeNull();
    act(() => setValue(fieldOf('serviceTitle'), 'Co'));
    expect(host!.textContent).toContain('serviceErrorTitle');
    // The message under the field is red text, and the field itself is marked invalid (the kit outlines it in red).
    expect(host!.querySelector('[role="alert"]')?.className).toContain('text-error');
    expect(fieldOf('serviceTitle').getAttribute('aria-invalid')).toBe('true');
  });

  it('creates one service on a double click, since a create cannot be repeated safely', async () => {
    let finish: (saved: ServiceOwner) => void = () => {};
    harness.saveService.mockReturnValue(new Promise<ServiceOwner>((resolve) => { finish = resolve; }));
    render(null);
    act(() => setValue(fieldOf('serviceTitle'), 'Consulta'));
    const save = buttonWith('save');
    // Both clicks land before React re-renders the button as disabled.
    await act(async () => {
      save.click();
      save.click();
    });
    expect(harness.saveService).toHaveBeenCalledTimes(1);
    await act(async () => finish(owner({ status: 'pending' })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a paid service needs a value it can read in the currency’s decimals, and sends the currency with it', async () => {
    harness.saveService.mockResolvedValue(owner({ status: 'pending' }));
    render(null);
    act(() => setValue(fieldOf('serviceTitle'), 'Consulta'));
    act(() => switchWith('serviceFree').click());
    // The euro takes two decimals, so the case that cannot be read is in a currency with none (XOF).
    act(() => setValue(fieldOf('serviceCurrency'), 'XOF'));
    act(() => setValue(fieldOf('serviceValue'), '1500,5'));
    expect(host!.textContent).toContain('serviceErrorPrice');
    expect(buttonWith('save').disabled).toBe(true);

    act(() => setValue(fieldOf('serviceCurrency'), 'EUR'));
    act(() => setValue(fieldOf('serviceValue'), '49,9'));
    expect(buttonWith('save').disabled).toBe(false);
  });
});

describe('ServiceEditor: an existing service', () => {
  it('sends only what changed, as a PATCH', async () => {
    harness.saveService.mockResolvedValue(owner({ title: 'Novo título' }));
    render(owner());
    act(() => setValue(fieldOf('serviceTitle'), 'Novo título'));
    await clickAsync(buttonWith('save'));
    expect(harness.saveService).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', { title: 'Novo título' });
  });

  it('warns that changing the title or description of an active service sends it back to review', () => {
    render(owner());
    expect(host!.textContent).not.toContain('serviceEditWarning');
    act(() => setValue(fieldOf('serviceDescriptionLabel'), 'Outra descrição'));
    expect(host!.textContent).toContain('serviceEditWarning');
  });

  it('keeps the Save button off while nothing has changed', () => {
    render(owner());
    expect(buttonWith('save').disabled).toBe(true);
  });

  it('a rejected service waits for a content change before it is resubmitted; a pause alone is not one', () => {
    render(owner({ status: 'rejected', adminMessage: 'Falta o preço.' }));
    expect(buttonWith('serviceResubmit').disabled).toBe(true);
    expect(host!.textContent).toContain('Falta o preço.');
    act(() => switchWith('serviceFree').click());
    expect(buttonWith('serviceResubmit').disabled).toBe(false);
  });

  it('shows the moderator\'s message as written, dollar signs included', () => {
    const message = 'Preço em $& e $\' e $` — reveja.';
    render(owner({ status: 'rejected', adminMessage: message }));
    expect(host!.textContent).toContain(`Mensagem da equipa: ${message}`);
    // A refusal is red text (with a red border), never a fill.
    expect(host!.querySelector('.hubd-offer-reason')?.className).toContain('text-error');
  });

  it('can save again after a refusal', async () => {
    harness.saveService.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(owner({ title: 'Novo título' }));
    render(owner());
    act(() => setValue(fieldOf('serviceTitle'), 'Novo título'));
    await clickAsync(buttonWith('save'));
    await clickAsync(buttonWith('save'));
    expect(harness.saveService).toHaveBeenCalledTimes(2);
  });

  it('a pause alone does not resubmit a rejected service', () => {
    render(owner({ status: 'rejected' }));
    act(() => switchWith('servicePausedSwitch').click());
    expect(buttonWith('serviceResubmit').disabled).toBe(true);
  });

  it('names a refusal under the field it is about, and nothing else', async () => {
    harness.saveService.mockRejectedValue({ code: '422', hint: 'service_field_invalid', details: 'price', message: 'x' });
    render(owner());
    act(() => setValue(fieldOf('serviceTitle'), 'Novo título'));
    await clickAsync(buttonWith('save'));
    const alerts = Array.from(host!.querySelectorAll('[role="alert"]')).map((node) => node.textContent);
    expect(alerts).toContain('serviceErrorPrice');
    expect(alerts).not.toContain('serviceErrorTitle');
  });
});

describe('ServiceEditor: the face-to-face section', () => {
  it('is closed with its reason while the account has no video', () => {
    render(owner(), false);
    const closed = Array.from(host!.querySelectorAll('fieldset[disabled]'));
    expect(closed.some((fieldset) => fieldset.querySelector('legend')?.textContent === 'serviceSectionVideo')).toBe(true);
    expect(host!.textContent).toContain('serviceVideoUnavailable');
  });

  it('turning the switch on offers the optional choice first, as the default', () => {
    render(owner(), true);
    act(() => switchWith('serviceVideoSwitch').click());
    expect(isChosen(buttonWith('serviceVideoOptional'))).toBe(true);
    expect(isChosen(buttonWith('serviceVideoOnly'))).toBe(false);
  });
});
