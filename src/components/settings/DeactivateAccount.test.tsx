// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ fetchAccountExitHold: vi.fn(), addToast: vi.fn(), confirm: vi.fn() }));

vi.mock('../../lib/accountClient', () => ({ fetchAccountExitHold: mocks.fetchAccountExitHold }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' } }) }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));

import { DeactivateAccountCard } from './DeactivateAccount';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
  vi.stubGlobal('confirm', mocks.confirm);
  mocks.confirm.mockReturnValue(true);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(<QueryClientProvider client={client}><DeactivateAccountCard /></QueryClientProvider>));
  await flush();
  await flush();
}

const button = () => host.querySelector('button.ui-pill') as HTMLButtonElement;

describe('Deactivate account', () => {
  it('sends the member to the support, as before, when nothing holds the account', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue({ count: 0, until: null });
    await show();
    expect(host.querySelector('.account-exit-hold')).toBeNull();
    expect(button().disabled).toBe(false);
    act(() => { button().click(); });
    expect(mocks.confirm).toHaveBeenCalledWith('confirmAccountDeactivation');
    expect(mocks.addToast).toHaveBeenCalledWith('contactSupportToDeactivate', 'info');
  });

  it('asks nothing of the support when the member declines', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue({ count: 0, until: null });
    mocks.confirm.mockReturnValue(false);
    await show();
    act(() => { button().click(); });
    expect(mocks.addToast).not.toHaveBeenCalled();
  });

  it('says why a specialist with confirmed services cannot ask yet, and the button waits', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue({ count: 3, until: '2026-11-20T15:00:00.000Z' });
    await show();
    const notice = host.querySelector('.account-exit-hold');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('accountExitHeldMany');
    expect(button().disabled).toBe(true);
    act(() => { button().click(); });
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.addToast).not.toHaveBeenCalled();
  });

  it('shows nothing special when the hold cannot be known: the staff\'s own deactivation is refused by the database', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue(null);
    await show();
    expect(host.querySelector('.account-exit-hold')).toBeNull();
    expect(button().disabled).toBe(false);
  });
});
