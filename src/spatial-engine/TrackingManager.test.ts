import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { TrackingManager } from './TrackingManager';
import type { DeviceCapabilities } from './types';
import * as capabilities from './capabilities';
import * as factory from './detectProvider';

function caps(overrides: Partial<DeviceCapabilities> = {}): DeviceCapabilities {
  return {
    hasCamera: true,
    hasGeolocation: true,
    hasWebXR: false,
    hasDeviceOrientation: true,
    hasMagnetometer: true,
    hasGyroscope: true,
    hasAccelerometer: true,
    ...overrides,
  };
}

/** A provider that starts cleanly, or refuses if `fail` is set. */
function fakeProvider(mode: any, fail = false) {
  return {
    mode,
    start: fail ? vi.fn().mockRejectedValue(new Error(`${mode}_refused`)) : vi.fn().mockResolvedValue(undefined),
    stop: vi.fn(),
    onPose: vi.fn().mockReturnValue(() => {}),
    getCapabilities: vi.fn(),
  };
}

describe('TrackingManager mode selection', () => {
  let created: any[] = [];

  // These run under the Node test environment, where `window` is undefined —
  // which also exercises the guard that keeps the native-bridge lookup safe
  // outside a browser.
  beforeEach(() => {
    created = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockChain(deviceCaps: DeviceCapabilities, failing: string[] = []) {
    vi.spyOn(capabilities, 'detectCapabilities').mockResolvedValue(deviceCaps);
    vi.spyOn(factory, 'createProvider').mockImplementation((mode) => {
      const provider = fakeProvider(mode, failing.includes(mode));
      created.push(provider);
      return provider as any;
    });
  }

  it('prefers WebXR when the browser supports immersive-ar', async () => {
    mockChain(caps({ hasWebXR: true }));
    const manager = new TrackingManager();
    expect(await manager.start()).toBe('WEBXR');
  });

  it('uses COMPASS when there is no WebXR but a magnetometer exists', async () => {
    mockChain(caps({ hasWebXR: false, hasMagnetometer: true }));
    const manager = new TrackingManager();
    expect(await manager.start()).toBe('COMPASS');
  });

  // The whole point of the rework: a missing compass must degrade, not block.
  it('falls back to VISUAL when the device has no magnetometer', async () => {
    mockChain(caps({ hasWebXR: false, hasMagnetometer: false }));
    const manager = new TrackingManager();
    expect(await manager.start()).toBe('VISUAL');
    expect(manager.getState().status).toBe('active');
  });

  it('falls back to RADAR when there is no camera and no compass', async () => {
    mockChain(caps({ hasWebXR: false, hasMagnetometer: false, hasCamera: false }));
    const manager = new TrackingManager();
    expect(await manager.start()).toBe('RADAR');
  });

  it('demotes a mode that is advertised but refuses to start', async () => {
    // Device claims WebXR, then the session request fails — a very common
    // real-world case (no AR runtime, expired user gesture).
    mockChain(caps({ hasWebXR: true, hasMagnetometer: true }), ['WEBXR']);
    const manager = new TrackingManager();
    expect(await manager.start()).toBe('COMPASS');
    expect(manager.getState().degradedFrom).toEqual(['WEBXR']);
  });

  it('keeps degrading through several refusals', async () => {
    mockChain(caps({ hasWebXR: true, hasMagnetometer: true }), ['WEBXR', 'COMPASS', 'VISUAL']);
    const manager = new TrackingManager();
    expect(await manager.start()).toBe('RADAR');
    expect(manager.getState().degradedFrom).toEqual(['WEBXR', 'COMPASS', 'VISUAL']);
  });

  it('errors only when nothing at all can run', async () => {
    mockChain(caps({ hasWebXR: false, hasGeolocation: false, hasMagnetometer: false, hasCamera: false }));
    const manager = new TrackingManager();
    await expect(manager.start()).rejects.toThrow('no_tracking_mode_available');
    expect(manager.getState().status).toBe('error');
  });

  it('stops the refused provider before trying the next one', async () => {
    mockChain(caps({ hasWebXR: true, hasMagnetometer: true }), ['WEBXR']);
    const manager = new TrackingManager();
    await manager.start();
    // Leaking sensor listeners from a failed attempt is exactly the kind of
    // thing that silently drains a phone battery.
    expect(created[0].stop).toHaveBeenCalled();
  });
});
