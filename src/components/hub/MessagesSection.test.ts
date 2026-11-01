// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubClientRow } from '../../lib/professionalHub';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchHubClients: vi.fn(),
  openMessages: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../../lib/professionalHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/professionalHub')>()),
  fetchHubClients: mocks.fetchHubClients,
}));

import { MessagesSection } from './MessagesSection';

let host: HTMLDivElement;
let root: Root;

const ROWS: HubClientRow[] = [
  { client_id: 'c1', full_name: 'Ana Ferreira', avatar_url: null, stage: 'new_lead', bookings_total: 1, bookings_pending: 1, next_appointment_at: null, last_interaction_at: null, note_count: 0 },
  { client_id: 'c2', full_name: null, avatar_url: null, stage: 'active', bookings_total: 4, bookings_pending: 0, next_appointment_at: null, last_interaction_at: null, note_count: 0 },
];

async function renderSection() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(MessagesSection))));
  });
  for (let turn = 0; turn < 4; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const people = () => Array.from(host.querySelectorAll('.dash-rows li.dash-row')).map((row) => row.querySelector('.dash-row-title')?.textContent);
const tab = (label: string) => Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((node) => node.textContent?.startsWith(label));

beforeEach(() => {
  mocks.fetchHubClients.mockResolvedValue(ROWS);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('Mensagens', () => {
  it('lists the people the specialist already works with, with the count of the waiting ones in orange on its tab', async () => {
    await renderSection();
    expect(people()).toEqual(['Ana Ferreira', 'hubUnknownClient']);
    expect(tab('hubStageNewLead')?.querySelector('.dash-chip--accent')?.textContent).toBe('1');
    expect(tab('hubAllStages')?.querySelector('.dash-chip')).toBeNull();
  });

  it('filters the people who wait for an answer, and the ones who do not', async () => {
    await renderSection();
    await act(async () => tab('hubStageNewLead')?.click());
    expect(people()).toEqual(['Ana Ferreira']);
    expect(tab('hubStageNewLead')?.getAttribute('aria-selected')).toBe('true');
    await act(async () => tab('hubStageActive')?.click());
    expect(people()).toEqual(['hubUnknownClient']);
  });

  it('says what is missing for the filter chosen', async () => {
    mocks.fetchHubClients.mockResolvedValue([ROWS[1]]);
    await renderSection();
    await act(async () => tab('hubStageNewLead')?.click());
    expect(host.querySelector('.dash-empty')?.textContent).toBe('hubNoLeadsToAnswer');
  });

  it('hands every conversation and the inbox to the platform\'s messages', async () => {
    await renderSection();
    const open = host.querySelector<HTMLButtonElement>('li.dash-row button[aria-label="hubOpenConversation"]');
    await act(async () => open?.click());
    expect(mocks.openMessages).toHaveBeenCalledWith(expect.anything(), '/messages?type=user&id=c1');
    const inbox = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'hubOpenInbox');
    await act(async () => inbox?.click());
    expect(mocks.openMessages).toHaveBeenLastCalledWith(expect.anything());
  });

  it('says in red that the list could not be read, keeps the card, and asks again on request', async () => {
    mocks.fetchHubClients.mockRejectedValue(new Error('down'));
    await renderSection();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('hubLoadError');
    expect(host.querySelector('.dash-card-title')?.textContent).toBe('hubNavMessages');
    mocks.fetchHubClients.mockResolvedValue(ROWS);
    await act(async () => Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'retry')?.click());
    for (let turn = 0; turn < 3; turn += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    expect(people()).toHaveLength(2);
  });
});
