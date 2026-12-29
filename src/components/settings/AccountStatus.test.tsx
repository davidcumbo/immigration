// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchAccountStanding: vi.fn(),
  submitAccountAppeal: vi.fn(),
}));

vi.mock('../../lib/accountStandingClient', () => ({
  fetchAccountStanding: mocks.fetchAccountStanding,
  submitAccountAppeal: mocks.submitAccountAppeal,
}));
vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { mfa: { listFactors: async () => ({ data: { totp: [] }, error: null }) } } },
}));
vi.mock('../../lib/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'viewer-1', email: 'a@example.test', email_confirmed_at: '2026-01-01' }, profile: { id: 'viewer-1', status: 'active' } }),
}));
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'en' }),
}));
vi.mock('../../lib/i18n/language', () => ({
  localeTag: () => 'en-GB',
}));
vi.mock('../../lib/professionalHub', () => ({ useHubBusinessProfile: () => ({ data: null }) }));
vi.mock('../Avatar', () => ({ Avatar: () => null }));

import { AccountStatus } from './AccountStatus';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

async function renderStatus() {
  await act(async () => {
    root.render(<MemoryRouter><AccountStatus /></MemoryRouter>);
  });
  await flush();
}

describe('AccountStatus appeal form', () => {
  it('keeps the form hidden until standing is known', async () => {
    mocks.fetchAccountStanding.mockReturnValue(new Promise(() => {}));
    await renderStatus();
    expect(host.textContent).not.toContain('accountStatusAppealSend');
    expect(host.textContent).not.toContain('accountStatusAppealUsed');
  });

  it('shows the form when the one appeal is still unused', async () => {
    mocks.fetchAccountStanding.mockResolvedValue({
      status: 'ok',
      standing: { removedPosts: 0, removedPostsCapped: false, trust: null, appealUsed: false },
    });
    await renderStatus();
    expect(host.textContent).toContain('accountStatusAppealSend');
  });

  it('keeps the form hidden when standing could not be read', async () => {
    mocks.fetchAccountStanding.mockResolvedValue({ status: 'failed' });
    await renderStatus();
    expect(host.textContent).toContain('accountStatusUnknown');
    expect(host.textContent).not.toContain('accountStatusAppealSend');
    expect(host.textContent).not.toContain('accountStatusAppealUsed');
  });

  it('shows each active lock with its reason and end', async () => {
    mocks.fetchAccountStanding.mockResolvedValue({
      status: 'ok',
      standing: {
        removedPosts: 0,
        removedPostsCapped: false,
        appealUsed: false,
        trust: {
          level: 1,
          points: 0,
          strikes: 1,
          lastViolationAt: null,
          restrictedDm: true,
          restrictions: [{ feature: 'dm', until: '2027-01-15T12:00:00.000Z', reason: 'Too many messages' }],
        },
      },
    });
    await renderStatus();
    expect(host.textContent).toContain('dm');
    expect(host.textContent).toContain('Too many messages');
    expect(host.textContent).toContain('accountStatusRestrictionUntil');
  });

  it('hides the form after the one appeal is used', async () => {
    mocks.fetchAccountStanding.mockResolvedValue({
      status: 'ok',
      standing: { removedPosts: 0, removedPostsCapped: false, trust: null, appealUsed: true },
    });
    await renderStatus();
    expect(host.textContent).toContain('accountStatusAppealUsed');
    expect(host.textContent).not.toContain('accountStatusAppealSend');
  });
});
