// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubBusinessProfile } from '../../lib/professionalHub';
import type { OwnerVerificationRequest, OwnerVerificationState } from '../../lib/specialistVerification';

const harness = vi.hoisted(() => ({
  fetchVerificationState: vi.fn(),
  requestVerification: vi.fn(),
  addToast: vi.fn(),
}));

/** Copy the assertions read: every other key comes back as its own name. */
const COPY: Record<string, string> = vi.hoisted(() => ({
  verifyRejectedWithNote: 'not approved: {note}',
  verifyRevoked: 'withdrawn on {date}: {reason}',
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'en' }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/storage', () => ({
  uploadToR2: vi.fn(async (_bucket: string, file: File) => ({ key: `private/specialist-docs/viewer/${file.name}`, url: 'https://example.test/doc' })),
}));
vi.mock('../../lib/specialistVerification', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/specialistVerification')>()),
  fetchVerificationState: harness.fetchVerificationState,
  requestVerification: harness.requestVerification,
}));
// The device's location is the one thing a test cannot ask a browser for: a button stands in for it.
vi.mock('../DeviceLocationCapture', async () => {
  const React = await import('react');
  return {
    DeviceLocationCapture: ({ onChange }: { onChange: (location: { latitude: number; longitude: number; accuracy: number | null; at: string } | null) => void }) =>
      React.createElement('button', { type: 'button', onClick: () => onChange({ latitude: 38.7, longitude: -9.1, accuracy: 12, at: '2026-10-31T10:00:00.000Z' }) }, 'share-location'),
  };
});

import { VerificationCard } from './VerificationCard';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const BUSINESS: HubBusinessProfile = {
  id: 'b1', owner_id: 'u1', public_id: null, status: 'active', categories: null, category: null, address: null, email: null, phone: null,
  continent_id: null, country_id: null, is_verified: false, admin_message: null, deactivated_until: null,
  name: 'Daniel Paulo', business_name: 'EDX Immigration', logo_url: null,
};

const REQUEST: OwnerVerificationRequest = {
  id: 'v1', status: 'PENDING', legal_name: 'Daniel Paulo Lda', country_code: 'PT', tax_id_masked: '•••• 6789', registration_number: 'CP 12345',
  website_url: 'https://example.com', created_at: '2026-10-01T10:00:00Z', reviewed_at: null, review_note: null, revoked_at: null, revoke_reason: null,
};

function state(overrides: Partial<OwnerVerificationState> = {}): OwnerVerificationState {
  return {
    business_id: 'b1',
    status: 'UNVERIFIED',
    page_status: 'active',
    policies: { require_registration: false, require_website: false, require_location: false },
    latest: null,
    ...overrides,
  };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
let client: QueryClient;

async function settle() {
  for (let turn = 0; turn < 4; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => root!.render(React.createElement(QueryClientProvider, { client }, React.createElement(VerificationCard, { business: BUSINESS }))));
  await settle();
}

const text = () => host!.textContent ?? '';
const chip = () => host!.querySelector('.dash-card-head .dash-chip');
const form = () => host!.querySelector('form');
function buttonWith(label: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === label);
  if (!button) throw new Error(`no button ${label}`);
  return button;
}
function fieldOf(labelKey: string) {
  const label = Array.from(host!.querySelectorAll('label')).find((node) => node.textContent?.includes(labelKey));
  const control = label ? host!.querySelector<HTMLInputElement | HTMLSelectElement>(`[id="${label.htmlFor}"]`) : null;
  if (!control) throw new Error(`no field labelled ${labelKey}`);
  return control;
}
async function fill(control: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    form()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle();
}

beforeEach(() => {
  harness.fetchVerificationState.mockReset();
  harness.requestVerification.mockReset();
  harness.addToast.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('the page\'s verification, as a dashboard card', () => {
  it('shows a verified page with the seal\'s green chip and nothing to ask', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({ status: 'VERIFIED', latest: { ...REQUEST, status: 'APPROVED', reviewed_at: '2026-10-10T10:00:00Z' } }));
    await render();
    expect(host!.querySelector('.dash-card-title')?.textContent).toBe('verifyTitle');
    expect(chip()?.classList.contains('dash-chip--good')).toBe(true);
    expect(chip()?.textContent).toBe('verifyStatusVerified');
    expect(chip()?.querySelector('svg.verified-badge')).not.toBeNull();
    expect(host!.querySelector('.hubd-state--good')).not.toBeNull();
    expect(form()).toBeNull();
  });

  it('shows a request in review in the video\'s orange, with no form to send another', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({ status: 'PENDING', latest: REQUEST }));
    await render();
    expect(chip()?.classList.contains('dash-chip--accent')).toBe(true);
    expect(chip()?.textContent).toBe('verifyStatusPending');
    expect(host!.querySelector('.hubd-state--wait')?.textContent).toContain('verifyPendingSince');
    expect(form()).toBeNull();
  });

  it('says in red why a request was not approved, keeps the chip neutral and offers the form again, filled with the last request', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({ status: 'REJECTED', latest: { ...REQUEST, status: 'REJECTED', review_note: 'wrong tax id' } }));
    await render();
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('not approved: wrong tax id');
    expect(alert?.className).toContain('text-error');
    expect(chip()?.className).toBe('dash-chip');
    expect(form()).not.toBeNull();
    expect(fieldOf('verifyLegalName').value).toBe('Daniel Paulo Lda');
    expect(fieldOf('verifyCountry').value).toBe('PT');
    // The tax number never comes back: only its masked tail is said, and the field starts empty.
    expect(fieldOf('verifyTaxId').value).toBe('');
  });

  it('says in red that a withdrawn verification was withdrawn, and offers a new request', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({
      latest: { ...REQUEST, status: 'REVOKED', revoked_at: '2026-10-20T10:00:00Z', revoke_reason: 'outdated data' },
    }));
    await render();
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('withdrawn on');
    expect(alert?.textContent).toContain('outdated data');
    expect(alert?.className).toContain('text-error');
    expect(form()).not.toBeNull();
  });

  it('does not offer the request until the team has approved the page', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({ page_status: 'pending' }));
    await render();
    expect(text()).toContain('verifyPageNotActive');
    expect(form()).toBeNull();
  });

  it('says in red when the state cannot be read, and reads it again on request', async () => {
    harness.fetchVerificationState.mockRejectedValueOnce(new Error('down'));
    harness.fetchVerificationState.mockResolvedValueOnce(state({ status: 'PENDING', latest: REQUEST }));
    await render();
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.querySelector('p')?.textContent).toBe('verifyLoadError');
    expect(alert?.querySelector('p')?.className).toContain('text-error');
    await act(async () => {
      buttonWith('retry').click();
    });
    await settle();
    expect(harness.fetchVerificationState).toHaveBeenCalledTimes(2);
    expect(chip()?.textContent).toBe('verifyStatusPending');
  });

  it('shows a placeholder while the state is read', async () => {
    harness.fetchVerificationState.mockReturnValue(new Promise(() => undefined));
    await render();
    expect(host!.querySelector('.dash-skeleton')).not.toBeNull();
    expect(host!.querySelector('.dash-card')).toBeNull();
  });

  it('names the first thing wrong, in red, before anything is sent', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({ policies: { require_registration: true, require_website: false, require_location: true } }));
    await render();
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrLegalName');
    expect(host!.querySelector('[role="alert"]')?.className).toContain('text-error');
    await fill(fieldOf('verifyLegalName'), 'Daniel Paulo Lda');
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrCountry');
    await fill(fieldOf('verifyCountry'), 'PT');
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrTaxId');
    await fill(fieldOf('verifyTaxId'), '123456789');
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrRegistrationRequired');
    await fill(fieldOf('verifyRegistrationRequiredLabel'), 'CP 12345');
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrLocationRequired');
    await act(async () => {
      buttonWith('share-location').click();
    });
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrDocsRequired');
    expect(harness.requestVerification).not.toHaveBeenCalled();
  });

  it('refuses a website that is not https, and sends the request with the location when everything is in order', async () => {
    harness.fetchVerificationState.mockResolvedValue(state({ policies: { require_registration: false, require_website: false, require_location: true } }));
    harness.requestVerification.mockResolvedValue('v2');
    await render();
    await fill(fieldOf('verifyLegalName'), 'Daniel Paulo Lda');
    await fill(fieldOf('verifyCountry'), 'PT');
    await fill(fieldOf('verifyTaxId'), '123456789');
    await fill(fieldOf('verifyWebsite'), 'http://insecure.example');
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrWebsite');
    await fill(fieldOf('verifyWebsite'), 'https://example.com');
    await act(async () => {
      buttonWith('share-location').click();
    });
    const files = Array.from(host!.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'doc.jpg', { type: 'image/jpeg' });
    for (const input of files) {
      Object.defineProperty(input, 'files', { value: [photo] });
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    await submit();
    expect(harness.requestVerification).toHaveBeenCalledWith({
      businessId: 'b1',
      legalName: 'Daniel Paulo Lda',
      countryCode: 'PT',
      taxId: '123456789',
      registrationNumber: '',
      websiteUrl: 'https://example.com',
      location: { latitude: 38.7, longitude: -9.1, accuracy: 12, at: '2026-10-31T10:00:00.000Z' },
      idDocumentKey: 'private/specialist-docs/viewer/doc.jpg',
      selfieKey: 'private/specialist-docs/viewer/doc.jpg',
      professionKey: 'private/specialist-docs/viewer/doc.jpg',
    });
    expect(harness.addToast).toHaveBeenCalledWith('verifyRequestSent', 'success');
  });

  it('says in red what the database refused, and does not say the request was sent', async () => {
    harness.fetchVerificationState.mockResolvedValue(state());
    harness.requestVerification.mockRejectedValue({ hint: 'already_pending', message: '{}' });
    await render();
    await fill(fieldOf('verifyLegalName'), 'Daniel Paulo Lda');
    await fill(fieldOf('verifyCountry'), 'PT');
    await fill(fieldOf('verifyTaxId'), '123456789');
    const files = Array.from(host!.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'doc.jpg', { type: 'image/jpeg' });
    for (const input of files) {
      Object.defineProperty(input, 'files', { value: [photo] });
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    await submit();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe('verifyErrAlreadyPending');
    expect(host!.querySelector('[role="alert"]')?.className).toContain('text-error');
    expect(harness.addToast).not.toHaveBeenCalled();
  });
});
