import { afterEach, describe, expect, it } from 'vitest';
import { emitOpenPath, emitUpdateRequired, installNativeBridge, nativeBridge, onOpenPath, onUpdateRequired, resetNativeBridge, type NativeBridge } from './nativeBridge';

afterEach(() => resetNativeBridge());

describe('the native bridge', () => {
  it('is null until the phone installs one', () => {
    expect(nativeBridge()).toBeNull();
    const fake = { platform: 'ios', appVersion: '1.0.0' } as unknown as NativeBridge;
    installNativeBridge(fake);
    expect(nativeBridge()).toBe(fake);
  });
});

describe('paths the OS asks the app to open', () => {
  it('reach a listener at once, and wait for one when none is there yet', () => {
    const seen: string[] = [];
    emitOpenPath('/post/1');
    const stop = onOpenPath((path) => seen.push(path));
    expect(seen).toEqual(['/post/1']);
    emitOpenPath('/profile/2');
    expect(seen).toEqual(['/post/1', '/profile/2']);
    stop();
    emitOpenPath('/x');
    expect(seen).toEqual(['/post/1', '/profile/2']);
    // Only the latest unconsumed path is kept.
    emitOpenPath('/a');
    emitOpenPath('/b');
    const late: string[] = [];
    onOpenPath((path) => late.push(path));
    expect(late).toEqual(['/b']);
  });
});

describe('an update the Worker requires', () => {
  it('is remembered for a listener that comes later', () => {
    const seen: string[] = [];
    emitUpdateRequired({ minVersion: '2.0.0', storeUrl: null });
    onUpdateRequired((info) => seen.push(info.minVersion));
    expect(seen).toEqual(['2.0.0']);
    emitUpdateRequired({ minVersion: '2.1.0', storeUrl: 'https://apps.apple.com/app/id1' });
    expect(seen).toEqual(['2.0.0', '2.1.0']);
  });
});
