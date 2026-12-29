// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServicePublic } from '../../lib/serviceCatalog';

const mocks = vi.hoisted(() => ({ fetchBookingMenu: vi.fn(), t: (key: string) => key }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'pt' }) }));
vi.mock('../../lib/bookings', () => ({ fetchBookingMenu: mocks.fetchBookingMenu, bookingErrorMessageKey: () => 'error' }));
vi.mock('../../lib/serviceCatalog', async (original) => ({ ...(await original<typeof import('../../lib/serviceCatalog')>()), fetchMyServices: vi.fn() }));

import { BusinessServices } from './BusinessServices';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const service = (id: string, title: string, description: string): ServicePublic => ({
  id, title, description, includes: [], requirements: [], excludes: [], sessionMinutes: 30, turnaroundValue: 3, turnaroundUnit: 'days', price: 0, currency: null,
  confirmation: 'manual', videoMode: 'optional', paused: false, status: 'active', bookable: true,
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.fetchBookingMenu.mockResolvedValue({
    bookable: true, reason: null, videoAvailable: true,
    services: [service('s1', 'Agendamento na VFS', 'Fazemos o teu agendamento.'), service('s2', 'Legalização em França', 'Acompanhamos o processo.')],
  });
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

async function render(onBook = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><MemoryRouter><BusinessServices businessId="b1" viewerId="u1" onBook={onBook} onSignIn={() => {}} /></MemoryRouter></QueryClientProvider>);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return onBook;
}

describe('the profile\'s services: a list, and the details in a dialog', () => {
  it('draws one row per service — title and facts — and no card, description or book button until one is opened', async () => {
    await render();
    const rows = Array.from(host.querySelectorAll('.service-list > button'));
    expect(rows.map((row) => row.querySelector('.ui-row-title')?.textContent)).toEqual(['Agendamento na VFS', 'Legalização em França']);
    expect(rows[0].querySelector('.ui-row-desc')?.textContent).toContain('30');
    expect(document.body.textContent).not.toContain('Fazemos o teu agendamento.');
    expect(document.body.querySelector('[aria-label^="bookNow"]')).toBeNull();
  });

  it('opens the tapped service\'s card in a dialog, and booking from it closes the dialog first', async () => {
    const onBook = await render();
    await act(async () => { (host.querySelectorAll('.service-list > button')[1] as HTMLButtonElement).click(); });
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Legalização em França');
    expect(dialog?.textContent).toContain('Acompanhamos o processo.');
    expect(dialog?.textContent).not.toContain('Fazemos o teu agendamento.');
    await act(async () => { (dialog!.querySelector('[aria-label^="bookNow"]') as HTMLButtonElement).click(); });
    expect(onBook).toHaveBeenCalledWith('s2');
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});
