// @vitest-environment jsdom
/**
 * Registering as a specialist, laid out as Settings is (the owner, 2026-11-01): a list — the profile, then a
 * row per topic with what it holds — and a screen per row, addressed by ?section=. What was typed survives
 * moving between screens; leaving the page with it asks first.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  profile: { full_name: 'Daniel Paulo', avatar_url: 'https://example.com/a.png', profession: 'Engenheiro', country: null, poster_url: '' } as Record<string, unknown>,
  auth: null as unknown,
  language: { t: (key: string) => key, language: 'pt' },
  toasts: [] as string[],
}));
state.auth = { session: { user: { id: 'u1' } }, sessionLoading: false, user: { id: 'u1' }, profile: state.profile, loading: false };

vi.mock('../lib/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => state.language }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: (message: string) => { state.toasts.push(message); } }) }));
vi.mock('../lib/professionalHub', () => ({ useHubBusinessProfile: () => ({ isPending: false, isError: false, data: null, refetch: vi.fn() }) }));
vi.mock('../hooks/useCanvasCatalog', () => ({ useCanvasEntry: () => ({ data: null }) }));
vi.mock('../lib/canvas/catalog', () => ({ resolveCanvasUrl: () => '' }));
vi.mock('../lib/referenceGeo', () => ({
  fetchContinents: async () => [{ id: '1', name: 'África' }],
  fetchCountriesByContinent: async () => [{ id: 'c1', name: 'Angola', continent_id: '1' }],
  countryByName: async () => null,
}));
vi.mock('../lib/specialistProfile', () => ({ registerSpecialist: vi.fn(), describeSpecialistError: () => 'specialistErrGeneric' }));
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
vi.mock('../components/ui/PageHeader', () => ({
  PageHeader: ({ onBack, title }: { onBack?: () => void; title: React.ReactNode }) =>
    React.createElement('header', null, React.createElement('button', { 'aria-label': 'Back', onClick: onBack }), React.createElement('h1', null, title)),
}));

import { RegisterBusinessPage } from './RegisterBusinessPage';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let where = '';
const Where = () => { const loc = useLocation(); where = loc.pathname + loc.search; return null; };

const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const click = async (element: Element | null | undefined) => {
  await act(async () => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
const back = () => click(host.querySelector('[aria-label="Back"]'));
const type = async (selector: string, value: string) => {
  const field = host.querySelector(selector) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const mount = async (entry: string) => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[entry]}><Where /><RegisterBusinessPage /></MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
};

beforeEach(() => {
  state.toasts = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  window.scrollTo = vi.fn();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('the list', () => {
  it('shows the profile and one row for each topic still to fill', async () => {
    await mount('/register-business');
    expect(host.textContent).toContain('Daniel Paulo');
    for (const topic of ['categories', 'locationAndContact', 'reviewAndSubmit']) expect(button(topic)).toBeDefined();
  });

  it('opens the screen a row names, and shows the list for a section it does not know', async () => {
    await mount('/register-business');
    await click(button('locationAndContact'));
    expect(host.querySelector('h1')?.textContent).toBe('locationAndContact');
    expect(host.querySelector('#specialist-continent')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await mount('/register-business?section=nope');
    expect(button('categories')).toBeDefined();
  });

  it('keeps what was chosen when the person goes back to the list, and says how many', async () => {
    await mount('/register-business?section=categories');
    await click(button('lawyer'));
    expect(button('lawyer')?.getAttribute('aria-pressed')).toBe('true');
    await back();
    expect(button('categories')?.textContent).toContain('1/5');
  });
});

describe('leaving the page', () => {
  it('goes to the profile without asking when nothing was typed or chosen', async () => {
    await mount('/register-business');
    await back();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(where).toBe('/profile');
  });

  it('asks first when something was chosen, and stays when the person declines', async () => {
    await mount('/register-business?section=categories');
    await click(button('lawyer'));
    await back();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await back();
    expect(window.confirm).toHaveBeenCalledWith('discardChanges');
    expect(where).toContain('/register-business');
    await back();
    expect(where).toBe('/profile');
  });
});

describe('the contact fields', () => {
  it('says in red that an email is not one, as it is typed', async () => {
    await mount('/register-business?section=location');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await type('#specialist-email', 'isto-nao-e-um-email');
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('specialistErrContact');
    expect(alert?.className).toContain('text-error');
  });
});

describe('a profile without a photo', () => {
  it('offers only the way to complete it', async () => {
    state.profile.avatar_url = '';
    await mount('/register-business');
    expect(button('categories')).toBeUndefined();
    expect(button('editProfile')).toBeDefined();
    state.profile.avatar_url = 'https://example.com/a.png';
  });
});
