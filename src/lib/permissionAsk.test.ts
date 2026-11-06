// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from './nativeBridge';
import {
  askBeforeDevice, permissionRemembered, rememberPermission, requestUserMedia, setPermissionAskHost, type PendingAsk,
} from './permissionAsk';

let shown: PendingAsk[] = [];
let stopHost: () => void = () => undefined;
const stubPermissions = (states: Record<string, string>) => vi.stubGlobal('navigator', {
  ...navigator,
  permissions: { query: async ({ name }: { name: string }) => ({ state: states[name] ?? 'prompt' }) },
  mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [] })) },
});
const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

beforeEach(() => {
  localStorage.clear();
  shown = [];
  stopHost = setPermissionAskHost((pending) => { if (pending) shown.push(pending); });
});
afterEach(() => {
  stopHost();
  resetNativeBridge();
  vi.unstubAllGlobals();
});

describe('HIMMIH TRIP asks before the browser does', () => {
  it('opens its question when the browser would ask, and Continuar lets the feature go on', async () => {
    stubPermissions({ microphone: 'prompt' });
    const answer = askBeforeDevice('microphone');
    await flush();
    expect(shown.map((p) => p.ask)).toEqual(['microphone']);
    shown[0].answer(true);
    expect(await answer).toBe(true);
  });

  it('"Agora não" stops the feature as a refusal would, without the browser asking', async () => {
    stubPermissions({ camera: 'prompt', microphone: 'prompt' });
    const opening = requestUserMedia({ video: true, audio: true });
    await flush();
    expect(shown[0].ask).toBe('camera+microphone');
    shown[0].answer(false);
    await expect(opening).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect((navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
  });

  it('asks nothing when the browser will not ask: already allowed, or already refused', async () => {
    stubPermissions({ geolocation: 'granted', camera: 'denied' });
    expect(await askBeforeDevice('geolocation')).toBe(true);
    expect(await askBeforeDevice('camera')).toBe(true);
    expect(shown).toEqual([]);
  });

  it('remembers what the member allowed and never asks again on this device, even when Safari forgot it', async () => {
    stubPermissions({ camera: 'prompt', microphone: 'prompt' });
    const opening = requestUserMedia({ video: true, audio: true });
    await flush();
    shown[0].answer(true);
    await opening;
    expect(permissionRemembered('camera') && permissionRemembered('microphone')).toBe(true);
    // The next visit: the browser says "prompt" again; HIMMIH TRIP does not.
    expect(await askBeforeDevice('camera+microphone')).toBe(true);
    expect(shown).toHaveLength(1);
  });

  it('a refusal in the browser forgets it again', () => {
    rememberPermission('microphone', true);
    rememberPermission('microphone', false);
    expect(permissionRemembered('microphone')).toBe(false);
  });

  it('in the native app the system asks in the app\'s own name: nothing is added', async () => {
    stubPermissions({ camera: 'prompt' });
    installNativeBridge({} as unknown as NativeBridge);
    expect(await askBeforeDevice('camera')).toBe(true);
    expect(shown).toEqual([]);
  });

  it('one question at a time: the second waits for the first', async () => {
    stubPermissions({ camera: 'prompt', geolocation: 'prompt' });
    const first = askBeforeDevice('camera');
    const second = askBeforeDevice('geolocation');
    await flush();
    expect(shown.map((p) => p.ask)).toEqual(['camera']);
    shown[0].answer(true);
    await first;
    await flush();
    expect(shown.map((p) => p.ask)).toEqual(['camera', 'geolocation']);
    shown[1].answer(false);
    expect(await second).toBe(false);
  });
});
