// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  event: null as Record<string, unknown> | null,
  profile: { id: 'org-1', role: 'user' } as { id: string; role: string },
  checkin: vi.fn(),
  participants: [] as Record<string, unknown>[],
}));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ profile: mocks.profile }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../lib/supabase', () => {
  const query: Record<string, unknown> = {
    select: () => query,
    eq: () => query,
    update: () => query,
    maybeSingle: () => Promise.resolve({ data: mocks.event }),
  };
  return {
    supabase: {
      from: () => query,
      rpc: async (name: string) => {
        if (name === 'checkin_participant') mocks.checkin();
        return { data: false, error: null };
      },
    },
  };
});
vi.mock('../hooks/queries/useCommunityManagement', () => ({
  useCommunityContributions: () => ({ data: [], refetch: async () => undefined }),
  useCommunityEventParticipants: () => ({ data: mocks.participants, isLoading: false, isError: false, refetch: async () => undefined }),
}));
vi.mock('../components/Avatar', () => ({ Avatar: () => <span /> }));
vi.mock('../components/QrScanner', () => ({ QrScanner: () => <div data-testid="scanner" /> }));

import { EventManagePage } from './EventManagePage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const day = (offset: number) => new Date(Date.now() + offset * 86400e3).toISOString().slice(0, 10);
const event = (offset: number) => ({
  id: 'e1', title: 'Jantar angolano', description: 'Um jantar', organizer_id: 'org-1', country_id: 'c-pt', city: 'Porto',
  venue_name: null, address: null, event_date: day(offset), start_time: '19:30:00', end_time: null, timezone: 'Europe/Lisbon',
  max_participants: null, contributions_enabled: false, contribution_currency: null, contribution_minimum: null,
});
const participant = (n: number, status: string) => ({
  registration_id: `r${n}`, user_id: `u${n}`, full_name: `Pessoa ${n}`, username: `p${n}`, avatar_url: null, status, total_count: 3,
});

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  sessionStorage.clear();
  mocks.addToast.mockClear();
  mocks.checkin.mockClear();
  mocks.profile = { id: 'org-1', role: 'user' };
  mocks.event = event(5);
  mocks.participants = [participant(1, 'inscrito'), participant(2, 'presente'), participant(3, 'inscrito')];
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const open = async (search = '') => {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[`/eventos/e1/gerir${search}`]}>
        <Routes><Route path="/eventos/:id/gerir" element={<><EventManagePage /><Where /></>} /></Routes>
      </MemoryRouter>,
    );
  });
};
const click = (el: Element | null | undefined) => act(() => { el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const entryRow = (label: string) => Array.from(host.querySelectorAll('.ui-list-row')).find((r) => r.querySelector('.ui-list-title')?.textContent === label);
const where = () => host.querySelector('[data-testid="where"]')!.textContent;
const bar = () => host.querySelector('header.ui-bar h1')!.textContent;

describe('managing an event, laid out as Settings is', () => {
  it('opens on a list: the event, what you can do, and the figures that open the list of people', async () => {
    await open();
    expect(bar()).toBe('Jantar angolano');
    expect(entryRow('editEvent')!.querySelector('.ui-list-chevron')).not.toBeNull();
    expect(entryRow('scanQrCode')).toBeDefined();
    const figures = ['statusInscrito', 'statusPresente', 'statusCancelou', 'statusNaoCompareceu'].map((key) => entryRow(key)!.querySelector('.ui-list-value')!.textContent);
    expect(figures).toEqual(['2', '1', '0', '0']);
    expect(host.querySelector('.ui-field')).toBeNull();
  });

  it('opens the people with the status of the figure that was pressed, and Back returns to the list', async () => {
    await open();
    click(entryRow('statusInscrito'));
    expect(where()).toBe('?section=participants&status=inscrito');
    expect(bar()).toBe('participantsList');
    const names = Array.from(host.querySelectorAll('.ui-card .ui-list-title')).map((n) => n.textContent);
    expect(names).toEqual(['Pessoa 1', 'Pessoa 3']);
    expect(host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe('statusInscrito');
    click(host.querySelector('header.ui-bar [aria-label="Back"]'));
    expect(where()).toBe('');
    expect(bar()).toBe('Jantar angolano');
  });

  it('checks a person in from their row', async () => {
    await open('?section=participants');
    const checkIn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'checkIn')!;
    await act(async () => { checkIn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(mocks.checkin).toHaveBeenCalledTimes(1);
  });

  it('shows the list, not a blank screen, for a section it does not know', async () => {
    await open('?section=nope');
    expect(bar()).toBe('Jantar angolano');
  });

  it('edits in its own screen: saving waits for a change, and leaving a change asks first', async () => {
    await open('?section=edit');
    expect(bar()).toBe('editEvent');
    expect(host.querySelectorAll('h2.ui-section-label')).toHaveLength(4);
    const save = host.querySelector<HTMLButtonElement>('[aria-label="saveChanges"]')!;
    expect(save.disabled).toBe(true);
    const title = host.querySelector<HTMLInputElement>('.ui-field input[type="text"]')!;
    expect(title.value).toBe('Jantar angolano');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Jantar de Natal');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(save.disabled).toBe(false);
    click(host.querySelector('header.ui-bar [aria-label="Back"]'));
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(where()).toBe('?section=edit');
    const leave = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent === 'hubLeaveConfirm')!;
    click(leave);
    expect(where()).toBe('');
  });

  it('closes editing once the event has ended, unless the person is an administrator', async () => {
    mocks.event = event(-3);
    await open('?section=edit');
    expect(bar()).toBe('Jantar angolano');
    expect(entryRow('editEvent')).toBeUndefined();
    expect(host.textContent).toContain('eventEndedNoEdit');
    act(() => root.unmount());
    root = createRoot(host);
    mocks.profile = { id: 'admin-1', role: 'admin' };
    await open('?section=edit');
    expect(bar()).toBe('editEvent');
  });

  it('is closed to someone who does not run the event', async () => {
    mocks.profile = { id: 'someone', role: 'user' };
    await open();
    expect(host.textContent).toContain('createEventGate');
    expect(host.querySelector('.ui-list-row')).toBeNull();
  });
});
