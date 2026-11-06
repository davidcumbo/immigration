// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubClientDetail, HubClientRow } from '../../lib/professionalHub';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchHubClients: vi.fn(),
  fetchHubClientDetail: vi.fn(),
  setHubClientStage: vi.fn(),
  addHubClientNote: vi.fn(),
  deleteHubClientNote: vi.fn(),
  openMessages: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../../lib/professionalHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/professionalHub')>()),
  fetchHubClients: mocks.fetchHubClients,
  fetchHubClientDetail: mocks.fetchHubClientDetail,
  setHubClientStage: mocks.setHubClientStage,
  addHubClientNote: mocks.addHubClientNote,
  deleteHubClientNote: mocks.deleteHubClientNote,
}));

import { ClientsSection } from './ClientsSection';

let host: HTMLDivElement;
let root: Root;

const ROWS: HubClientRow[] = [
  { client_id: 'c1', full_name: 'Ana Ferreira', avatar_url: null, stage: 'new_lead', bookings_total: 1, bookings_pending: 1, next_appointment_at: null, last_interaction_at: null, note_count: 0 },
  { client_id: 'c2', full_name: 'Kwame Mensah', avatar_url: null, stage: 'active', bookings_total: 4, bookings_pending: 0, next_appointment_at: null, last_interaction_at: null, note_count: 2 },
  { client_id: 'c3', full_name: 'Marta Silva', avatar_url: null, stage: 'archived', bookings_total: 2, bookings_pending: 0, next_appointment_at: null, last_interaction_at: null, note_count: 0 },
];

const DETAIL: HubClientDetail = {
  client: { id: 'c1', fullName: 'Ana Ferreira', avatarUrl: null, username: 'ana' },
  stage: 'contacted',
  bookings: [
    { id: 'b1', status: 'approved', startsAt: '2026-11-02T10:00:00.000Z', endsAt: '2026-11-02T11:00:00.000Z', timeZone: 'Europe/Lisbon', zoneAssumed: false, mode: 'standard', serviceTitle: 'Consulta', price: null, currency: null, createdAt: '2026-10-30T10:00:00.000Z' },
    { id: 'b2', status: 'cancelled', startsAt: '2026-10-02T10:00:00.000Z', endsAt: '2026-10-02T11:00:00.000Z', timeZone: 'Europe/Lisbon', zoneAssumed: false, mode: 'standard', serviceTitle: null, price: null, currency: null, createdAt: '2026-09-30T10:00:00.000Z' },
  ],
  notes: [{ id: 'n1', body: 'Prefere mensagens', createdAt: '2026-10-29T10:00:00.000Z' }],
};

async function settle(turns = 4) {
  for (let turn = 0; turn < turns; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderSection() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => {
    root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(ClientsSection))));
  });
  await settle();
}

const rows = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.dash-rows button.dash-row'));
const tab = (label: string) => Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((node) => node.textContent === label);
const drawer = () => host.querySelector('[role="dialog"]');
const drawerButton = (label: string) => Array.from(drawer()?.querySelectorAll('button') ?? []).find((node) => node.textContent === label);

function typeInto(control: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  mocks.fetchHubClients.mockResolvedValue(ROWS);
  mocks.fetchHubClientDetail.mockResolvedValue(DETAIL);
  mocks.setHubClientStage.mockResolvedValue(undefined);
  mocks.addHubClientNote.mockResolvedValue(undefined);
  mocks.deleteHubClientNote.mockResolvedValue(undefined);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('the list', () => {
  it('lists the clients, orange when a request waits, green when going well, grey when quiet', async () => {
    await renderSection();
    expect(rows()).toHaveLength(3);
    const chips = rows().map((row) => row.querySelector('.dash-chip')?.className);
    expect(chips).toEqual(['dash-chip dash-chip--accent', 'dash-chip dash-chip--good', 'dash-chip']);
    expect(rows()[1]?.textContent).toContain('Kwame Mensah');
    expect(rows()[1]?.textContent).toContain('2 hubNotesShort');
  });

  it('asks for the stage of the tab pressed, and shows every client again on "all"', async () => {
    mocks.fetchHubClients.mockImplementation(async (stage: string | null) => ROWS.filter((row) => !stage || row.stage === stage));
    await renderSection();
    expect(mocks.fetchHubClients).toHaveBeenLastCalledWith(null, '');
    expect(rows()).toHaveLength(3);
    await act(async () => tab('hubStageActive')?.click());
    await settle();
    expect(mocks.fetchHubClients).toHaveBeenLastCalledWith('active', '');
    expect(tab('hubStageActive')?.getAttribute('aria-selected')).toBe('true');
    expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining('Kwame Mensah')]);
    await act(async () => tab('hubAllStages')?.click());
    await settle();
    expect(tab('hubAllStages')?.getAttribute('aria-selected')).toBe('true');
    expect(rows()).toHaveLength(3);
  });

  it('searches by what is typed, and keeps the field while the answer loads', async () => {
    await renderSection();
    const field = host.querySelector<HTMLInputElement>('.dash-search input');
    if (!field) throw new Error('no search field');
    typeInto(field, 'ana');
    expect(mocks.fetchHubClients).toHaveBeenLastCalledWith(null, 'ana');
    expect(host.querySelector('.dash-search input')).toBe(field);
    await settle();
  });

  it('says so when no client is in the chosen stage', async () => {
    mocks.fetchHubClients.mockResolvedValue([]);
    await renderSection();
    expect(host.querySelector('.dash-empty')?.textContent).toBe('hubNoClients');
  });

  it('keeps the title, the search and the tabs when the list cannot be read, and asks again on request', async () => {
    mocks.fetchHubClients.mockRejectedValue(new Error('down'));
    await renderSection();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('hubLoadError');
    expect(host.querySelector('.dash-card-title')?.textContent).toBe('hubNavClients');
    expect(host.querySelector('.dash-search input')).not.toBeNull();

    mocks.fetchHubClients.mockResolvedValue(ROWS);
    await act(async () => Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'retry')?.click());
    await settle();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(rows()).toHaveLength(3);
  });
});

describe("one client's page", () => {
  async function openFirst() {
    await renderSection();
    await act(async () => rows()[0]?.click());
    await settle();
  }

  it('opens as a named dialog with the stage in ink, and the bookings in their own words and colours', async () => {
    await openFirst();
    expect(drawer()?.getAttribute('aria-modal')).toBe('true');
    expect(drawer()?.querySelector('h2')?.textContent).toBe('Ana Ferreira');
    expect(drawer()?.getAttribute('aria-labelledby')).toBe(drawer()?.querySelector('h2')?.id);
    expect(drawerButton('hubStageContacted')?.getAttribute('aria-pressed')).toBe('true');
    expect(drawerButton('hubStageContacted')?.className).toBe('dash-btn dash-btn--ink');
    expect(drawerButton('hubStageActive')?.getAttribute('aria-pressed')).toBe('false');
    const statuses = Array.from(drawer()?.querySelectorAll('li.dash-row > .dash-chip') ?? []);
    expect(statuses.map((chip) => chip.textContent)).toEqual(['bookingStatusApproved', 'bookingStatusCancelled']);
    expect(statuses.map((chip) => chip.className)).toEqual(['dash-chip dash-chip--good', 'dash-chip dash-chip--bad']);
    expect(drawer()?.textContent).toContain('hubNoService');
  });

  it('moves the client to the stage pressed', async () => {
    await openFirst();
    await act(async () => drawerButton('hubStageActive')?.click());
    expect(mocks.setHubClientStage).toHaveBeenCalledWith('c1', 'active');
    await settle();
    expect(mocks.addToast).toHaveBeenCalledWith('hubStageUpdated', 'success');
  });

  it('opens the conversation with the client', async () => {
    await openFirst();
    await act(async () => drawerButton('hubOpenConversation')?.click());
    expect(mocks.openMessages).toHaveBeenCalledWith(expect.anything(), '/messages?type=user&id=c1');
  });

  it('saves a private note trimmed, and only when there is something to save', async () => {
    await openFirst();
    const save = drawerButton('hubAddNote') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const field = drawer()?.querySelector('textarea');
    if (!field) throw new Error('no note field');
    typeInto(field, '  Enviou o registo  ');
    expect(save.disabled).toBe(false);
    await act(async () => {
      drawer()?.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mocks.addHubClientNote).toHaveBeenCalledWith('c1', 'Enviou o registo');
  });

  it('deletes a note by its own button', async () => {
    await openFirst();
    expect(drawer()?.textContent).toContain('Prefere mensagens');
    await act(async () => drawer()?.querySelector<HTMLButtonElement>('button[aria-label="delete"]')?.click());
    expect(mocks.deleteHubClientNote).toHaveBeenCalledWith('n1');
  });

  it('says a client with no bookings and no notes has none', async () => {
    mocks.fetchHubClientDetail.mockResolvedValue({ ...DETAIL, bookings: [], notes: [] });
    await openFirst();
    expect(drawer()?.querySelector('.dash-empty')?.textContent).toBe('hubNoBookingsForClient');
    expect(drawer()?.querySelectorAll('button[aria-label="delete"]')).toHaveLength(0);
  });

  it('says in red that the page could not be read, with a way to ask again, instead of showing an empty client', async () => {
    mocks.fetchHubClientDetail.mockRejectedValue(new Error('down'));
    await openFirst();
    const alert = drawer()?.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('hubLoadError');
    expect(alert?.className).toContain('text-error');
    expect(drawer()?.querySelector('textarea')).toBeNull();

    mocks.fetchHubClientDetail.mockResolvedValue(DETAIL);
    await act(async () => drawerButton('retry')?.click());
    await settle();
    expect(drawer()?.querySelector('[role="alert"]')).toBeNull();
    expect(drawer()?.querySelector('textarea')).not.toBeNull();
  });

  it('closes by its button and by the backdrop', async () => {
    await openFirst();
    await act(async () => drawer()?.querySelector<HTMLButtonElement>('.dash-dialog-head button')?.click());
    expect(drawer()).toBeNull();
    await act(async () => rows()[0]?.click());
    await settle();
    await act(async () => drawer()?.querySelector<HTMLButtonElement>(':scope > button')?.click());
    expect(drawer()).toBeNull();
  });
});
