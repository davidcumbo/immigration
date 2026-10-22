// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MentoringVideoState } from '../lib/mentoringAdmin';

const harness = vi.hoisted(() => ({
  fetchState: vi.fn(),
  setVideo: vi.fn(),
  setCode: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../lib/mentoringAdmin', () => ({
  fetchMentoringVideoState: harness.fetchState,
  setMentoringVideo: harness.setVideo,
  setMentoringVideoCode: harness.setCode,
}));
vi.mock('./ui/Modal', async () => {
  const React = await import('react');
  return {
    Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) =>
      React.createElement('section', { role: 'dialog', 'aria-label': title },
        React.createElement('h3', null, title), children, React.createElement('footer', null, footer)),
  };
});

import { AdminMentoringVideoSwitch } from './AdminMentoringVideoSwitch';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let host: HTMLDivElement | undefined;

const STATE = (over: Partial<MentoringVideoState> = {}): MentoringVideoState => ({
  enabled: true, hasCode: true, pilotBusinesses: 0, updatedAt: '2026-10-17T20:00:00.000Z', updatedByName: 'Equipa', providerHealth: null, ...over,
});

async function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root!.render(React.createElement(AdminMentoringVideoSwitch)); });
}
const toggle = () => host!.querySelector<HTMLButtonElement>('[role="switch"]')!;
const dialog = () => host!.querySelector('[role="dialog"]');
const buttonWith = (text: string) => [...host!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  harness.fetchState.mockReset();
  harness.setVideo.mockReset();
  harness.setCode.mockReset();
  harness.addToast.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('the face-to-face switch of the console', () => {
  it('shows the state the database holds, and who changed it', async () => {
    harness.fetchState.mockResolvedValue(STATE());
    await render();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(host!.textContent).toContain('adminVideoStateOn');
    expect(host!.textContent).toContain('adminVideoChanged');
  });

  it('turns off after a confirmation, without a code, once — and reloads what the database says', async () => {
    harness.fetchState.mockResolvedValueOnce(STATE()).mockResolvedValueOnce(STATE({ enabled: false }));
    let release: (value: null) => void = () => undefined;
    harness.setVideo.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    await render();
    await act(async () => { toggle().click(); });
    expect(dialog()?.getAttribute('aria-label')).toBe('adminVideoTurnOffTitle');
    // Nothing changes before the confirmation.
    expect(harness.setVideo).not.toHaveBeenCalled();
    await act(async () => { buttonWith('adminVideoTurnOff').click(); buttonWith('adminVideoTurnOff').click(); });
    expect(harness.setVideo).toHaveBeenCalledTimes(1);
    expect(harness.setVideo).toHaveBeenCalledWith(false, null);
    await act(async () => { release(null); });
    expect(harness.addToast).toHaveBeenCalledWith('adminVideoOffToast', 'success');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('turning on asks for the security code and shows a wrong one in red, keeping the switch off', async () => {
    harness.fetchState.mockResolvedValue(STATE({ enabled: false }));
    harness.setVideo.mockResolvedValue('adminInvalidCode');
    await render();
    await act(async () => { toggle().click(); });
    expect(dialog()?.getAttribute('aria-label')).toBe('adminVideoTurnOnTitle');
    expect(buttonWith('adminVideoTurnOn').disabled).toBe(true);
    await act(async () => { type(host!.querySelector<HTMLInputElement>('input[type="password"]')!, 'errado-123'); });
    await act(async () => { buttonWith('adminVideoTurnOn').click(); });
    expect(harness.setVideo).toHaveBeenCalledWith(true, 'errado-123');
    expect(host!.querySelector('.text-error')?.textContent).toContain('adminInvalidCode');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('with no code yet, turning on first asks to set one of at least 8 characters', async () => {
    harness.fetchState.mockResolvedValue(STATE({ enabled: false, hasCode: false }));
    harness.setCode.mockResolvedValue(null);
    await render();
    await act(async () => { toggle().click(); });
    expect(dialog()?.getAttribute('aria-label')).toBe('adminVideoSetCodeTitle');
    const input = host!.querySelector<HTMLInputElement>('input[type="password"]')!;
    await act(async () => { type(input, 'curto'); });
    expect(buttonWith('adminVideoSaveCode').disabled).toBe(true);
    await act(async () => { type(input, 'codigo-seguro-1'); });
    await act(async () => { buttonWith('adminVideoSaveCode').click(); });
    expect(harness.setCode).toHaveBeenCalledWith('codigo-seguro-1', null);
    expect(harness.setVideo).not.toHaveBeenCalled();
  });

  it('a provider that refuses the platform is one line in red (the text-error token, never a fill), saying which refusal; a healthy one says nothing', async () => {
    const show = async (state: MentoringVideoState) => {
      if (root) {
        act(() => root!.unmount());
        host?.remove();
      }
      harness.fetchState.mockResolvedValue(state);
      await render();
    };
    const refusing = (code: 'auth_error' | 'config_error') => STATE({
      providerHealth: { ok: false, code, since: '2026-10-17T20:15:00+00:00', checkedAt: '2026-10-17T20:20:00+00:00' },
    });
    await show(refusing('auth_error'));
    const alert = host!.querySelectorAll('.text-error');
    expect(alert).toHaveLength(1);
    expect(alert[0].textContent).toBe('adminVideoProviderAuthError');
    expect(alert[0].className).not.toMatch(/\bbg-/);
    // The switch itself is unaffected: an admin can still turn video off.
    expect(toggle().disabled).toBe(false);

    await show(refusing('config_error'));
    expect(host!.querySelector('.text-error')?.textContent).toBe('adminVideoProviderConfigError');

    for (const providerHealth of [null, { ok: true, code: 'ok' as const, since: '2026-10-17T20:15:00+00:00', checkedAt: '2026-10-17T20:15:00+00:00' }]) {
      await show(STATE({ providerHealth }));
      expect(host!.querySelector('.text-error')).toBeNull();
      expect(host!.textContent).not.toMatch(/adminVideoProvider/);
    }
  });

  it('a failed read says so in red and offers to try again; the switch stays disabled', async () => {
    harness.fetchState.mockRejectedValue(new Error('offline'));
    await render();
    expect(toggle().disabled).toBe(true);
    expect(host!.querySelector('.text-error')?.textContent).toContain('hubLoadError');
  });
});
