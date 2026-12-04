// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// /dashboard for a member who owns no business page: the list of Settings (the owner, 2026-11-01), the support chat
// as a screen (?section=support; the older ?chat=true opens it), and the specialist's own workspace left alone.

const hub = vi.hoisted(() => ({
  business: null as unknown,
  memberId: 'aaaaaaaa-0000-4000-8000-000000000001',
  supportId: 'bbbbbbbb-0000-4000-8000-000000000002',
}));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));

vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({
    user: { id: hub.memberId },
    profile: { id: hub.memberId, full_name: 'Daniel', avatar_url: 'a.jpg' },
    signOut: vi.fn(),
  }),
}));
vi.mock('../lib/supabase', () => {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'or', 'order', 'eq']) query[method] = () => query;
  query.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
  query.maybeSingle = async () => ({ data: { companions_count: 20, accompanying_count: 0 }, error: null });
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      rpc: async () => ({ data: { bookings: 3, messages: 12, groups: 5 }, error: null }),
      from: () => query,
      channel: () => channel,
      getChannels: () => [],
      removeChannel: vi.fn(),
    },
  };
});
vi.mock('../lib/supportContact', () => ({ fetchSupportContactId: async () => hub.supportId }));
vi.mock('../lib/socialApi', () => ({ messageApi: { sendAdmin: vi.fn() } }));
vi.mock('../lib/storage', () => ({ uploadToR2: vi.fn() }));
vi.mock('../components/useImageCropper', () => ({ useImageCropper: () => ({ requestCrop: vi.fn(), cropper: null }) }));
vi.mock('../components/Avatar', () => ({ Avatar: () => <span /> }));
vi.mock('../components/booking/BookingCard', () => ({ BookingCard: () => <article data-testid="booking" /> }));
vi.mock('../components/booking/useBookings', () => ({
  useBookingPages: () => ({ data: { pages: [{ items: [{ id: 'b1' }] }] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('../hooks/useAccompanyRelationship', () => ({
  useAccompanyRelationship: () => ({
    companionCount: 20,
    accompanyingCount: 0,
    isAccompanying: false,
    loading: false,
    busy: false,
    error: false,
    accompany: async () => undefined,
    unaccompany: async () => undefined,
  }),
}));
vi.mock('./ProfessionalHub', () => ({
  ProfessionalHub: () => <div data-testid="hub" />,
  useHubBusinessProfile: () => ({ data: hub.business, isLoading: false }),
}));

import { Dashboard } from './Dashboard';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  hub.business = null;
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const Address = () => <output data-testid="address">{useLocation().search}</output>;

async function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Dashboard /><Address /></MemoryRouter></QueryClientProvider>,
  ));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}

const barTitle = () => host.querySelector('.ui-bar h1')?.textContent;
const headings = () => Array.from(host.querySelectorAll('h2.ui-list-heading')).map((heading) => heading.textContent);
const address = () => host.querySelector('[data-testid="address"]')!.textContent;

describe('the member\'s dashboard', () => {
  it('is Settings\' list: who they are, then groups of rows with their numbers and a chevron', async () => {
    await renderAt('/dashboard');
    expect(barTitle()).toBe('Dashboard');
    expect(host.querySelector('.ui-list-title.settings-name')?.textContent).toBe('Daniel');
    expect(headings()).toEqual(['memberActivityGroup', 'upcomingConsultations', 'memberToolsGroup']);
    const activity = Array.from(host.querySelectorAll('nav[aria-label="memberActivityGroup"] .ui-list-row'));
    expect(activity.map((row) => row.textContent)).toEqual(['bookings3', 'messages12', 'groups5']);
    expect(host.querySelectorAll('[data-testid="booking"]').length).toBe(1);
  });

  it('opens the support chat as its own screen from the messages row, and Back returns to the list', async () => {
    await renderAt('/dashboard');
    await act(async () => { (host.querySelectorAll('nav[aria-label="memberActivityGroup"] .ui-list-row')[1] as HTMLElement).click(); });
    expect(address()).toBe('?section=support');
    expect(barTitle()).toBe('supportLabel');
    expect(host.querySelector('.content-chat-composer textarea')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('.ui-bar button[aria-label="Back"]')!.click());
    expect(address()).toBe('');
    expect(barTitle()).toBe('Dashboard');
  });

  it('opens the same screen from the older ?chat=true link, and puts the address right', async () => {
    await renderAt('/dashboard?chat=true');
    expect(address()).toBe('?section=support');
    expect(barTitle()).toBe('supportLabel');
  });

  it('shows the list for a section it does not have', async () => {
    await renderAt('/dashboard?section=nonsense');
    expect(barTitle()).toBe('Dashboard');
  });

  it('leaves a specialist\'s workspace alone: the Hub, not the member\'s list', async () => {
    hub.business = { id: 'b1' };
    await renderAt('/dashboard');
    expect(host.querySelector('[data-testid="hub"]')).not.toBeNull();
    expect(host.querySelector('.ui-list-page')).toBeNull();
  });
});
