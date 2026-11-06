// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordTransferEvidence, setSelfieHost, transferEvidenceForm, type SelfieSession } from './transferEvidenceCapture';

/**
 * The bank-transfer evidence on the device: each part only when the device allows it, never a selfie without the
 * visible host, and the request it precedes always goes ahead.
 */
const fix = (latitude: number, longitude: number, accuracy = 12.34) => ({
  coords: { latitude, longitude, accuracy }, timestamp: Date.parse('2026-11-06T15:30:45Z'),
});

function stubDevice(options: { position?: ReturnType<typeof fix> | 'denied'; camera?: boolean }) {
  const stop = vi.fn();
  vi.stubGlobal('navigator', {
    ...navigator,
    permissions: { query: async () => ({ state: 'granted' }) },
    geolocation: {
      getCurrentPosition: (ok: PositionCallback, fail: PositionErrorCallback) => {
        if (options.position === 'denied' || !options.position) fail({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: 'no' } as GeolocationPositionError);
        else ok(options.position as unknown as GeolocationPosition);
      },
    },
    mediaDevices: options.camera
      ? { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) }
      : undefined,
  });
  return { stop };
}

afterEach(() => vi.unstubAllGlobals());

describe('recordTransferEvidence', () => {
  it('sends the location and the selfie the host took, and stops the camera', async () => {
    const { stop } = stubDevice({ position: fix(-8.838333, 13.234444), camera: true });
    const shown: Array<SelfieSession | null> = [];
    const unhost = setSelfieHost((session) => {
      shown.push(session);
      session?.finish(new Blob(['jpeg'], { type: 'image/gif' }));
    });
    const send = vi.fn(async (_form: FormData) => undefined);
    await recordTransferEvidence('HK', send);
    unhost();
    const form = send.mock.calls[0][0];
    expect(form.get('purpose')).toBe('HK');
    expect(form.get('latitude')).toBe('-8.838333');
    expect(form.get('longitude')).toBe('13.234444');
    expect(form.get('accuracy')).toBe('12.3');
    expect(form.get('located_at')).toBe('2026-11-06T15:30:45.000Z');
    expect(form.get('file')).toBeInstanceOf(Blob);
    expect(form.get('photo_taken_at')).toBeTruthy();
    expect(stop).toHaveBeenCalled();
    // The host was shown the camera, then closed.
    expect(shown.at(0)).not.toBeNull();
    expect(shown.at(-1)).toBeNull();
  });

  it('never takes a selfie without a host to show it, and goes on with the location alone', async () => {
    stubDevice({ position: fix(38.7223, -9.1393), camera: true });
    const send = vi.fn(async (_form: FormData) => undefined);
    await recordTransferEvidence('HP', send);
    expect(send.mock.calls[0][0].get('file')).toBeNull();
    expect(send.mock.calls[0][0].get('latitude')).toBe('38.7223');
  });

  it('"Agora não" on the selfie, a refused location, no camera: nothing is sent and nothing throws', async () => {
    stubDevice({ position: 'denied', camera: true });
    const unhost = setSelfieHost((session) => session?.finish(null));
    const send = vi.fn(async (_form: FormData) => undefined);
    await recordTransferEvidence('HT', send);
    unhost();
    expect(send).not.toHaveBeenCalled();
    stubDevice({ position: 'denied', camera: false });
    await expect(recordTransferEvidence('HA', send)).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('a gateway that fails never stops the request', async () => {
    stubDevice({ position: fix(1, 2), camera: false });
    await expect(recordTransferEvidence('HB', async () => { throw new Error('down'); })).resolves.toBeUndefined();
  });

  it('builds no form when there is nothing to send', () => {
    expect(transferEvidenceForm('HC', { photo: null, location: null })).toBeNull();
  });
});
