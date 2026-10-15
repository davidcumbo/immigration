/**
 * The one AbortSignal helper the consumer bundle may use for a timed-out fetch: the native
 * `AbortSignal.timeout` where it exists, a controller and a timer where it does not (iOS
 * before 15.4), with the same outcome either way.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeoutSignal } from './timeoutSignal';

const native = AbortSignal.timeout;

afterEach(() => {
  Object.defineProperty(AbortSignal, 'timeout', { value: native, configurable: true, writable: true });
  vi.useRealTimers();
});

describe('timeoutSignal', () => {
  it('uses the platform signal when the engine has one', async () => {
    const spy = vi.fn((ms: number) => native.call(AbortSignal, ms));
    Object.defineProperty(AbortSignal, 'timeout', { value: spy, configurable: true, writable: true });
    const signal = timeoutSignal(20);
    expect(spy).toHaveBeenCalledWith(20);
    expect(signal.aborted).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(signal.aborted).toBe(true);
  });

  it('aborts after the delay without the platform signal, exactly like the native one', async () => {
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true, writable: true });
    vi.useFakeTimers();
    const signal = timeoutSignal(5000);
    const aborted = vi.fn();
    signal.addEventListener('abort', aborted);
    await vi.advanceTimersByTimeAsync(4999);
    expect(signal.aborted).toBe(false);
    expect(aborted).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    expect(aborted).toHaveBeenCalledTimes(1);
    expect((signal.reason as { name?: string } | undefined)?.name).toBe('TimeoutError');
  });

  it('makes a fetch that never answers reject instead of hanging', async () => {
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true, writable: true });
    vi.useFakeTimers();
    const hanging = (_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    const request = hanging('/x', { signal: timeoutSignal(1000) });
    const outcome = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
  });
});
