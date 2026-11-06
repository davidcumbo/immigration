// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from './nativeBridge';
import { queryDevicePermission } from './devicePermissions';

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
