// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  deleteMyAccount: vi.fn(),
  fetchAccountExitHold: vi.fn(),
  addToast: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('../../lib/accountClient', () => ({ deleteMyAccount: mocks.deleteMyAccount, fetchAccountExitHold: mocks.fetchAccountExitHold }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, signOut: mocks.signOut }) }));
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => (key === 'deleteAccountWord' ? 'ELIMINAR' : key), language: 'pt' }),
}));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));

import { DeleteAccountRow } from './DeleteAccount';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
  mocks.signOut.mockResolvedValue(undefined);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

async function openSheet() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(
    <QueryClientProvider client={client}><MemoryRouter><DeleteAccountRow /></MemoryRouter></QueryClientProvider>,
  ));
  act(() => { (host.querySelector('button.ui-chip') as HTMLButtonElement).click(); });
  await flush();
  await flush();
}

function typeTheWord() {
  const input = host.querySelector('.delete-account-input') as HTMLInputElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setValue.call(input, 'eliminar');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const confirmButton = () => host.querySelector('.delete-account-confirm') as HTMLButtonElement;
const holdNotice = () => host.querySelector('.account-exit-hold');

describe('Delete account', () => {
  it('deletes once the word is typed when nothing holds the account', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue({ count: 0, until: null });
    mocks.deleteMyAccount.mockResolvedValue('deleted');
    await openSheet();
    expect(holdNotice()).toBeNull();
    expect(confirmButton().disabled).toBe(true);
    typeTheWord();
    expect(confirmButton().disabled).toBe(false);
    await act(async () => { confirmButton().click(); });
    expect(mocks.deleteMyAccount).toHaveBeenCalledTimes(1);
    expect(mocks.addToast).toHaveBeenCalledWith('deleteAccountDone', 'success');
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it('says why, before the word is typed, to a specialist with confirmed services — and the button waits', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue({ count: 2, until: '2026-11-20T15:00:00.000Z' });
    await openSheet();
    const notice = holdNotice();
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('accountExitHeldMany');
    typeTheWord();
    expect(confirmButton().disabled).toBe(true);
    await act(async () => { confirmButton().click(); });
    expect(mocks.deleteMyAccount).not.toHaveBeenCalled();
  });

  it('reads the numbers again and says so when the database refuses after the sheet opened', async () => {
    mocks.fetchAccountExitHold.mockResolvedValueOnce(null).mockResolvedValue({ count: 1, until: '2026-11-20T15:00:00.000Z' });
    mocks.deleteMyAccount.mockResolvedValue('blocked');
    await openSheet();
    expect(holdNotice()).toBeNull();
    typeTheWord();
    await act(async () => { confirmButton().click(); });
    await flush();
    expect(mocks.addToast).toHaveBeenCalledWith('accountExitHeldGeneric', 'error');
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.fetchAccountExitHold).toHaveBeenCalledTimes(2);
    expect(holdNotice()?.textContent).toContain('accountExitHeldOne');
    expect(confirmButton().disabled).toBe(true);
  });

  it('keeps the old messages for the other failures', async () => {
    mocks.fetchAccountExitHold.mockResolvedValue(null);
    mocks.deleteMyAccount.mockResolvedValue('unavailable');
    await openSheet();
    typeTheWord();
    await act(async () => { confirmButton().click(); });
    expect(mocks.addToast).toHaveBeenCalledWith('deleteAccountUnavailable', 'error');
    mocks.deleteMyAccount.mockResolvedValue('failed');
    await act(async () => { confirmButton().click(); });
    expect(mocks.addToast).toHaveBeenCalledWith('deleteAccountFailed', 'error');
  });
});
