// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  insert: vi.fn(),
  profile: { id: 'u1', role: 'admin', platform_role: 'member' } as { id: string; role: string; platform_role: string; leadership_country_id?: string },
  countryRow: null as { id: string; name: string; continent_id: string } | null,
}));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ profile: mocks.profile }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../lib/supabase', () => {
  const query: Record<string, unknown> = {
    select: () => query,
    eq: () => query,
    order: () => Promise.resolve({ data: [{ code: 'EUR', name: 'Euro' }] }),
    insert: (row: unknown) => { mocks.insert(row); return query; },
  };
  return { supabase: { from: () => query, rpc: async () => ({ data: [] }) } };
});
vi.mock('../lib/referenceGeo', () => ({
  countryById: async () => mocks.countryRow,
  fetchContinents: async () => [],
  fetchCountriesByContinent: async () => [],
}));

import { CreateEventPage } from './CreateEventPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  mocks.addToast.mockClear();
  mocks.insert.mockClear();
  mocks.profile = { id: 'u1', role: 'admin', platform_role: 'member' };
  mocks.countryRow = null;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const open = async (url = '/eventos/criar') => {
  await act(async () => { root.render(<MemoryRouter initialEntries={[url]}><CreateEventPage /><Where /></MemoryRouter>); });
};
const click = (el: Element | null | undefined) => act(() => { el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const row = (label: string) => Array.from(host.querySelectorAll('button.ui-list-row')).find((b) => b.textContent?.includes(label));
const where = () => host.querySelector('[data-testid="where"]')!.textContent;
const back = () => host.querySelector('header.ui-bar [aria-label="Back"]');

describe('creating an event, laid out as Settings is', () => {
  it('opens on a list: the parts of the form as rows with a chevron, then the create button', async () => {
    await open();
    expect(host.querySelector('header.ui-bar h1')!.textContent).toBe('createEvent');
    const rows = Array.from(host.querySelectorAll('button.ui-list-row'));
    expect(rows.map((r) => r.querySelector('.ui-list-title')!.textContent)).toEqual([
      'eventGeneralInfo', 'eventLocationStep', 'eventDateStep', 'maxParticipants', 'evCollectContributions',
    ]);
    expect(rows.every((r) => r.querySelector('.ui-list-chevron'))).toBe(true);
    expect(host.querySelectorAll('h2.ui-list-heading')).toHaveLength(2);
    expect(host.querySelector('.ui-pill--primary')!.textContent).toBe('createEvent');
    expect(host.querySelector('.ui-field')).toBeNull();
  });

  it('opens a screen with its fields as label-left rows, and Back returns to the list', async () => {
    await open();
    click(row('eventGeneralInfo'));
    expect(where()).toBe('?section=info');
    expect(host.querySelector('header.ui-bar h1')!.textContent).toBe('eventGeneralInfo');
    expect(host.querySelectorAll('.ui-card > .ui-field').length).toBeGreaterThanOrEqual(3);
    click(back());
    expect(where()).toBe('');
    expect(host.querySelector('header.ui-bar h1')!.textContent).toBe('createEvent');
  });

  it('lands on a screen from a link, and shows the list for a section it does not know', async () => {
    await open('/eventos/criar?section=participants');
    expect(host.querySelector('header.ui-bar h1')!.textContent).toBe('eventParticipantsStep');
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(2);
    act(() => root.unmount());
    root = createRoot(host);
    await open('/eventos/criar?section=nope');
    expect(host.querySelector('header.ui-bar h1')!.textContent).toBe('createEvent');
  });

  it('keeps what was typed when moving between screens, and shows it as the row\'s value', async () => {
    await open('/eventos/criar?section=info');
    const title = host.querySelector<HTMLInputElement>('.ui-field input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Jantar de boas-vindas');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(back());
    expect(row('eventGeneralInfo')!.querySelector('.ui-list-value')!.textContent).toBe('Jantar de boas-vindas');
  });

  it('asks before leaving with a draft, and leaves at once without one', async () => {
    await open('/eventos/criar?section=info');
    const title = host.querySelector<HTMLInputElement>('.ui-field input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Rascunho');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(back());
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    click(back());
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain('hubLeaveTitle');
  });

  it('refuses to create without the required parts, saying so', async () => {
    await open();
    click(host.querySelector('.ui-pill--primary'));
    expect(mocks.addToast).toHaveBeenCalledWith('fillAllRequiredFields', 'error');
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('lists the cities of the chosen country by itself, from the platform\'s ISO list, and keeps the one tapped (owner, 2026-11-01)', async () => {
    // A country leader: the country is fixed (Portugal), the city is chosen from the ISO city files — the REAL generated file.
    mocks.profile = { id: 'u3', role: 'user', platform_role: 'leader', leadership_country_id: 'c-pt' };
    mocks.countryRow = { id: 'c-pt', name: 'Portugal', continent_id: 'eu' };
    const files = await import('node:fs');
    const nodePath = await import('node:path');
    vi.stubGlobal('fetch', async (url: string) => {
      const file = nodePath.join(process.cwd(), 'public', String(url));
      return files.existsSync(file) ? { ok: true, json: async () => JSON.parse(files.readFileSync(file, 'utf8')) } : { ok: false, json: async () => ({}) };
    });
    try {
      await open('/eventos/criar?section=location');
      const city = host.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      expect(city.disabled).toBe(false);
      // The leader's own cities and the "+ Nova cidade" escape are gone.
      expect(host.querySelector('select option[value="__other__"]')).toBeNull();
      await act(async () => { city.focus(); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      const options = Array.from(host.querySelectorAll('[role="option"]')).map((option) => option.textContent ?? '');
      // Nothing typed yet, and the biggest cities of the country are already offered.
      expect(options.some((text) => text.includes('Lisboa'))).toBe(true);
      expect(options.some((text) => text.includes('Porto'))).toBe(true);
      expect(options.some((text) => text.includes('geoCityNotListed'))).toBe(false);
      act(() => (Array.from(host.querySelectorAll('[role="option"]')).find((option) => option.textContent?.includes('Lisboa')) as HTMLElement).click());
      click(back());
      expect(row('eventLocationStep')!.querySelector('.ui-list-value')!.textContent).toBe('Lisboa, Portugal');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is closed when the viewer is not signed in', async () => {
    mocks.profile = null as unknown as typeof mocks.profile;
    await open();
    expect(host.textContent).toContain('loginRequiredDesc');
    expect(host.querySelector('button.ui-list-row')).toBeNull();
  });

  it('lets a signed-in member create without monetization controls', async () => {
    mocks.profile = { id: 'u2', role: 'user', platform_role: 'member' };
    await open();
    expect(host.querySelector('button.ui-list-row')).not.toBeNull();
    expect(host.textContent).not.toContain('createEventGate');
    const titles = Array.from(host.querySelectorAll('button.ui-list-row .ui-list-title')).map((el) => el.textContent);
    expect(titles).not.toContain('evCollectContributions');
    click(row('maxParticipants'));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).not.toContain('cmTabContributions');
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(1);
  });

  it('still offers monetization to a country leader', async () => {
    mocks.profile = { id: 'u4', role: 'user', platform_role: 'leader', leadership_country_id: 'c-pt' };
    mocks.countryRow = { id: 'c-pt', name: 'Portugal', continent_id: 'eu' };
    await open('/eventos/criar?section=participants');
    expect(host.textContent).toContain('cmTabContributions');
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(2);
  });
});
