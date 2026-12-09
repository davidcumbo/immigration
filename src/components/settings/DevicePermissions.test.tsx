// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  levels: {} as Record<string, string>,
  requested: [] as Array<[string, string | undefined]>,
  answer: 'granted',
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../lib/devicePermissions', () => ({
  shownDevicePermission: async (name: string) => state.levels[name] ?? 'prompt',
  requestDevicePermission: async (name: string, userId?: string) => { state.requested.push([name, userId]); return state.answer; },
  watchDevicePermission: () => () => undefined,
}));

import { DevicePermissions } from './DevicePermissions';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const rowOf = (label: string) => Array.from(host.querySelectorAll('.ui-row, [class*="row"]')).find((row) => row.textContent?.includes(label)) as HTMLElement | undefined;
const allowButton = (label: string) => host.querySelector(`button[aria-label="permAllow: ${label}"]`) as HTMLButtonElement | null;

beforeEach(() => {
  Object.assign(state, { levels: { camera: 'prompt', microphone: 'granted', geolocation: 'denied' }, requested: [], answer: 'granted' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Settings › Permissões do dispositivo', () => {
  it('offers Ativar only for a permission not asked yet; the others say what the device allows', async () => {
    await act(async () => { root.render(<DevicePermissions />); });
    await settle();
    expect(allowButton('permCamera')).not.toBeNull();
    expect(allowButton('permMicrophone')).toBeNull();
    expect(allowButton('permLocation')).toBeNull();
    expect(host.textContent).toContain('permGranted');
    expect(host.textContent).toContain('permDenied');
    // Browser OS alerts need Notification.permission — same row on web and phone.
    expect(host.textContent).toContain('permNotifications');
    expect(allowButton('permNotifications')).not.toBeNull();
    expect(rowOf('permCamera')).toBeDefined();
  });

  it('Ativar asks the device and shows the answer', async () => {
    await act(async () => { root.render(<DevicePermissions />); });
    await settle();
    await act(async () => { allowButton('permCamera')?.click(); });
    await settle();
    expect(state.requested).toEqual([['camera', 'u1']]);
    expect(allowButton('permCamera')).toBeNull();
    expect(host.querySelectorAll('.settings-status-value--on')).toHaveLength(2);
  });

  it('a permission first allowed inside a feature shows as allowed when the screen comes back', async () => {
    await act(async () => { root.render(<DevicePermissions />); });
    await settle();
    state.levels.camera = 'granted';
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await settle();
    expect(allowButton('permCamera')).toBeNull();
    expect(state.requested).toEqual([]);
  });

  it('what the member allowed stays Ativado when the browser forgets it (Safari on an iPhone): no Ativar again', async () => {
    state.levels.camera = 'remembered';
    await act(async () => { root.render(<DevicePermissions />); });
    await settle();
    expect(allowButton('permCamera')).toBeNull();
    expect(host.textContent).toContain('permRemembered');
    expect(host.querySelectorAll('.settings-status-value--on')).toHaveLength(2);
  });
});
