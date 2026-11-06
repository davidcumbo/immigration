// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubBusinessProfile } from '../../lib/professionalHub';

const harness = vi.hoisted(() => ({
  menu: null as unknown,
  saveInteractiveMenu: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ profile: { full_name: 'Daniel Paulo', avatar_url: null } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/interactiveMenuQuery', () => ({
  interactiveMenuQueryOptions: () => ({ queryKey: ['hub-test-menu'], queryFn: async () => harness.menu }),
}));
vi.mock('../../lib/interactiveMenuSave', () => ({ saveInteractiveMenu: harness.saveInteractiveMenu }));
// Verification has its own suite; the editor is the platform's own dialog, drawn outside the page.
vi.mock('./VerificationCard', async () => {
  const React = await import('react');
  return { VerificationCard: () => React.createElement('section', { 'data-verification': '' }) };
});
vi.mock('../InteractiveMenuEditor', async () => {
  const React = await import('react');
  return {
    InteractiveMenuEditor: ({ onSave, onClose }: { onSave: (data: { description: string }) => void; onClose: () => void }) =>
      React.createElement('div', { 'data-editor': '' },
        React.createElement('button', { type: 'button', onClick: () => onSave({ description: 'novo' }) }, 'editor-save'),
        React.createElement('button', { type: 'button', onClick: onClose }, 'editor-close')),
  };
});

import { MyPageSection } from './MyPageSection';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const BUSINESS: HubBusinessProfile = {
  id: 'b1', owner_id: 'u1', public_id: null, status: 'active', categories: ['Vistos', 'Relocação'], category: null, address: 'Lisboa', email: null, phone: null,
  continent_id: null, country_id: null, is_verified: false, admin_message: null, deactivated_until: null,
  name: 'Daniel Paulo', business_name: 'EDX Immigration', logo_url: null,
};

const seen = { href: '' };
function Probe() {
  const location = useLocation();
  seen.href = location.pathname + location.search;
  return null;
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

async function settle() {
  for (let turn = 0; turn < 3; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(business: HubBusinessProfile = BUSINESS) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => root!.render(React.createElement(QueryClientProvider, { client },
    React.createElement(MemoryRouter, { initialEntries: ['/dashboard?section=mypage'] },
      React.createElement(MyPageSection, { business }),
      React.createElement(Probe)))));
  await settle();
}

function buttonWith(label: string): HTMLButtonElement {
  const button = Array.from(host!.ownerDocument.querySelectorAll('button')).find((node) => node.textContent?.includes(label));
  if (!button) throw new Error(`no button ${label}`);
  return button;
}
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
  await settle();
}

beforeEach(() => {
  harness.menu = null;
  harness.saveInteractiveMenu.mockReset();
  harness.addToast.mockReset();
  seen.href = '';
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('Hub › My page', () => {
  it('draws the identity, the verification and the page\'s rows as dashboard cards', async () => {
    await render();
    expect(host!.querySelector('.dash.dash-page')).not.toBeNull();
    expect(Array.from(host!.querySelectorAll('.dash-card-title')).map((node) => node.textContent)).toEqual(['hubNavMyPage', 'hubPageDetails']);
    expect(host!.querySelector('[data-verification]')).not.toBeNull();
    // The person's own name and the page's categories, as a visitor would read them.
    expect(host!.querySelector('.hubd-name')?.textContent).toBe('Daniel Paulo');
    expect(host!.querySelector('.hubd-identity .dash-row-desc')?.textContent).toBe('Vistos · Relocação');
    expect(host!.querySelector('.hubd-name svg.verified-badge')).toBeNull();
  });

  it('shows the seal beside the name once the page is verified', async () => {
    await render({ ...BUSINESS, is_verified: true });
    expect(host!.querySelector('.hubd-name svg.verified-badge')).not.toBeNull();
  });

  it('falls back to the address when the page has no categories', async () => {
    await render({ ...BUSINESS, categories: null });
    expect(host!.querySelector('.hubd-identity .dash-row-desc')?.textContent).toBe('Lisboa');
  });

  it('goes to the public page and to the professional data through the router', async () => {
    await render();
    await click(buttonWith('hubViewPublicPage'));
    expect(seen.href).toBe('/profile');
    await click(buttonWith('professionalData'));
    expect(seen.href).toBe('/profile/edit?section=specialist');
  });

  it('marks the menu row active only when the page has a menu', async () => {
    await render();
    expect(host!.querySelector('.dash-row .dash-chip--good')).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    harness.menu = { business_id: 'b1', description: '', color: '#2563eb', checklist: [], immigrationFeatures: {}, services: [], packages: [] };
    await render();
    expect(host!.querySelector('.dash-row .dash-chip--good')?.textContent).toBe('hubActive');
  });

  it('opens the menu editor from its row, outside the dashboard page, and saves through the shared path', async () => {
    harness.saveInteractiveMenu.mockResolvedValue(undefined);
    await render();
    expect(host!.querySelector('[data-editor]')).toBeNull();
    await click(buttonWith('interactiveMenuLabel'));
    expect(host!.querySelector('[data-editor]')).not.toBeNull();
    expect(host!.querySelector('.dash-page [data-editor]')).toBeNull();
    await click(buttonWith('editor-save'));
    expect(harness.saveInteractiveMenu).toHaveBeenCalledWith('b1', { description: 'novo' });
    expect(harness.addToast).toHaveBeenCalledWith('menuSaved', 'success');
    expect(host!.querySelector('[data-editor]')).toBeNull();
  });

  it('keeps the editor open and says so when the menu cannot be saved', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    harness.saveInteractiveMenu.mockRejectedValue(new Error('down'));
    await render();
    await click(buttonWith('interactiveMenuLabel'));
    await click(buttonWith('editor-save'));
    expect(harness.addToast).toHaveBeenCalledWith('errorSavingMenu', 'error');
    expect(host!.querySelector('[data-editor]')).not.toBeNull();
    quiet.mockRestore();
    await click(buttonWith('editor-close'));
    expect(host!.querySelector('[data-editor]')).toBeNull();
  });
});
