// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  identities: [{ provider: 'email' }] as Array<{ provider: string }>,
  updates: [] as unknown[],
  answer: null as null | { code: string; message: string },
  toasts: [] as string[],
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      updateUser: async (attributes: unknown) => { state.updates.push(attributes); return { error: state.answer }; },
      reauthenticate: async () => ({ error: null }),
      signOut: async () => ({ error: null }),
    },
  },
}));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'm@example.test', identities: state.identities } }) }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: (message: string) => state.toasts.push(message) }) }));

import { PasswordSettings } from './PasswordSettings';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const type = (input: Element | null, value: string) => act(() => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input?.dispatchEvent(new Event('input', { bubbles: true }));
});
const inputs = () => Array.from(host.querySelectorAll('input[type="password"]'));
const openForm = () => act(() => (host.querySelector('button[aria-expanded]') as HTMLButtonElement).click());
const submit = async () => {
  await act(async () => { (host.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await settle();
};

beforeEach(() => {
  Object.assign(state, { identities: [{ provider: 'email' }], updates: [], answer: null, toasts: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Settings › Segurança: changing the password asks for the current one first', () => {
  it('shows the current password first, and sends nothing without it', async () => {
    act(() => root.render(<PasswordSettings />));
    openForm();
    expect(inputs().map((i) => i.getAttribute('autocomplete'))).toEqual(['current-password', 'new-password', 'new-password']);
    type(inputs()[1], 'Nova-palavra-1');
    type(inputs()[2], 'Nova-palavra-1');
    await submit();
    expect(state.updates).toEqual([]);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('passwordCurrentRequired');
  });

  it('sends the current password with the new one, for Auth to check', async () => {
    act(() => root.render(<PasswordSettings />));
    openForm();
    type(inputs()[0], 'Antiga-palavra-1');
    type(inputs()[1], 'Nova-palavra-1');
    type(inputs()[2], 'Nova-palavra-1');
    await submit();
    expect(state.updates).toEqual([{ password: 'Nova-palavra-1', current_password: 'Antiga-palavra-1' }]);
    expect(state.toasts).toEqual(['passwordUpdatedSuccess']);
  });

  it('says so in red when Auth answers that the current password is wrong', async () => {
    state.answer = { code: 'current_password_invalid', message: 'Current password required when setting new password.' };
    act(() => root.render(<PasswordSettings />));
    openForm();
    type(inputs()[0], 'errada');
    type(inputs()[1], 'Nova-palavra-1');
    type(inputs()[2], 'Nova-palavra-1');
    await submit();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('passwordCurrentWrong');
    expect(alert?.className).toContain('text-error');
  });

  it('an account that signed in with Google or Apple only sets its first password without one', async () => {
    state.identities = [{ provider: 'google' }];
    act(() => root.render(<PasswordSettings />));
    openForm();
    expect(inputs()).toHaveLength(2);
    type(inputs()[0], 'Nova-palavra-1');
    type(inputs()[1], 'Nova-palavra-1');
    await submit();
    expect(state.updates).toEqual([{ password: 'Nova-palavra-1' }]);
  });
});
