// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from './nativeBridge';
import { queryDevicePermission, requestDevicePermission, watchDevicePermission } from './devicePermissions';

afterEach(() => {
  resetNativeBridge();
  vi.unstubAllGlobals();
});

describe('device permissions', () => {
  it('asks the Permissions API for the camera, microphone and location, without prompting', async () => {
    const query = vi.fn(async ({ name }: { name: string }) => ({ state: name === 'camera' ? 'granted' : name === 'microphone' ? 'denied' : 'prompt' }));
    vi.stubGlobal('navigator', { permissions: { query } });
    expect(await queryDevicePermission('camera')).toBe('granted');
    expect(await queryDevicePermission('microphone')).toBe('denied');
    expect(await queryDevicePermission('geolocation')).toBe('prompt');
    expect(query.mock.calls.map(([d]) => d.name)).toEqual(['camera', 'microphone', 'geolocation']);
  });

  it('answers unknown when the API is missing or refuses the name', async () => {
    vi.stubGlobal('navigator', {});
    expect(await queryDevicePermission('camera')).toBe('unknown');
    vi.stubGlobal('navigator', { permissions: { query: async () => { throw new TypeError('unsupported'); } } });
    expect(await queryDevicePermission('geolocation')).toBe('unknown');
  });

  it('reads notifications from the phone when there is one, else from the browser', async () => {
    vi.stubGlobal('Notification', { permission: 'default' });
    expect(await queryDevicePermission('notifications')).toBe('prompt');
    vi.stubGlobal('Notification', { permission: 'granted' });
    expect(await queryDevicePermission('notifications')).toBe('granted');
    installNativeBridge({ push: { permission: async () => 'denied' } } as unknown as NativeBridge);
    expect(await queryDevicePermission('notifications')).toBe('denied');
  });
});

describe('allowing a permission from Settings', () => {
  it('asks for the camera or the microphone and closes the stream at once', async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => ({ getTracks: () => [{ stop }, { stop }] }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    expect(await requestDevicePermission('camera')).toBe('granted');
    expect(await requestDevicePermission('microphone')).toBe('granted');
    expect(getUserMedia.mock.calls.map(([c]) => c)).toEqual([{ video: true }, { audio: true }]);
    expect(stop).toHaveBeenCalledTimes(4);
  });

  it('answers what the device says after a refusal or a dismissed question', async () => {
    const refused = Object.assign(new Error('no'), { name: 'NotAllowedError' });
    let state = 'denied';
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => { throw refused; } },
      permissions: { query: async () => ({ state }) },
    });
    expect(await requestDevicePermission('camera')).toBe('denied');
    state = 'prompt';
    expect(await requestDevicePermission('camera')).toBe('prompt');
    // Without a Permissions API to say otherwise, a refusal is a refusal.
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => { throw refused; } } });
    expect(await requestDevicePermission('microphone')).toBe('denied');
  });

  it('asks for the location: only a refusal is "denied", no fix still means allowed', async () => {
    const answer = (code: number | null) => vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (ok: () => void, fail: (e: { code: number; PERMISSION_DENIED: number }) => void) =>
          (code === null ? ok() : fail({ code, PERMISSION_DENIED: 1 })),
      },
    });
    answer(null);
    expect(await requestDevicePermission('geolocation')).toBe('granted');
    answer(1);
    expect(await requestDevicePermission('geolocation')).toBe('denied');
    answer(3);
    expect(await requestDevicePermission('geolocation')).toBe('granted');
  });

  it('on the phone, registers the device for the member as Settings › Notificações does', async () => {
    const register = vi.fn(async () => undefined);
    installNativeBridge({ push: { register, permission: async () => 'granted' } } as unknown as NativeBridge);
    expect(await requestDevicePermission('notifications', 'u1')).toBe('granted');
    expect(register).toHaveBeenCalledWith('u1');
  });

  it('answers unknown when the device has no way to ask', async () => {
    vi.stubGlobal('navigator', {});
    expect(await requestDevicePermission('camera')).toBe('unknown');
    expect(await requestDevicePermission('geolocation')).toBe('unknown');
  });

  it('tells the screen when the device changes its answer, until stopped', async () => {
    const listeners: Array<() => void> = [];
    const status = {
      state: 'prompt',
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.splice(listeners.indexOf(fn), 1),
    };
    vi.stubGlobal('navigator', { permissions: { query: async () => status } });
    const seen: string[] = [];
    const stop = watchDevicePermission('microphone', (next) => seen.push(next));
    await Promise.resolve();
    await Promise.resolve();
    status.state = 'granted';
    listeners.forEach((fn) => fn());
    expect(seen).toEqual(['granted']);
    stop();
    expect(listeners).toHaveLength(0);
  });
});
