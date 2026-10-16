import { describe, expect, it, vi } from 'vitest';
import { pendingToggleWrites, queueToggleWrite } from './shortsToggleWrites';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

describe('like/save toggle writes', () => {
  it('sends one key\'s writes in tap order and forgets the queue once it is idle', async () => {
    const first = deferred();
    const write = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
    queueToggleWrite('like:a', false, true, write, { onLatestFailed: vi.fn() });
    queueToggleWrite('like:a', true, false, write, { onLatestFailed: vi.fn() });
    await settle();
    expect(write.mock.calls).toEqual([[true]]);
    expect(pendingToggleWrites('like:a')).toBe(2);
    first.resolve();
    await settle();
    expect(write.mock.calls).toEqual([[true], [false]]);
    expect(pendingToggleWrites('like:a')).toBe(0);
  });

  it('keeps different keys independent', async () => {
    const held = deferred();
    const a = vi.fn().mockReturnValueOnce(held.promise);
    const b = vi.fn().mockResolvedValue(undefined);
    queueToggleWrite('like:a', false, true, a, { onLatestFailed: vi.fn() });
    queueToggleWrite('like:b', false, true, b, { onLatestFailed: vi.fn() });
    await settle();
    expect(b).toHaveBeenCalledTimes(1);
    held.resolve();
    await settle();
  });

  it('reports only the latest failure, and only when the server holds something else than that tap asked for', async () => {
    const failed = vi.fn();
    const done = vi.fn();
    // like ok, unlike fails: the server keeps the like → report.
    const write = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('x'));
    queueToggleWrite('like:c', false, true, write, { onLatestFailed: failed, onLatestDone: done });
    queueToggleWrite('like:c', true, false, write, { onLatestFailed: failed, onLatestDone: done });
    await settle();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();

    // like fails, unlike fails: the server never changed and holds "not liked" → nothing.
    const quiet = vi.fn();
    const both = vi.fn().mockRejectedValue(new Error('x'));
    queueToggleWrite('like:d', false, true, both, { onLatestFailed: quiet });
    queueToggleWrite('like:d', true, false, both, { onLatestFailed: quiet });
    await settle();
    expect(quiet).not.toHaveBeenCalled();

    // A single failed like → report.
    const single = vi.fn();
    queueToggleWrite('like:e', false, true, vi.fn().mockRejectedValue(new Error('x')), { onLatestFailed: single });
    await settle();
    expect(single).toHaveBeenCalledTimes(1);
  });

  it('calls onLatestDone only for the tap the reader ended on', async () => {
    const doneFirst = vi.fn();
    const doneLast = vi.fn();
    const write = vi.fn().mockResolvedValue(undefined);
    queueToggleWrite('save:f', false, true, write, { onLatestFailed: vi.fn(), onLatestDone: doneFirst });
    queueToggleWrite('save:f', true, false, write, { onLatestFailed: vi.fn(), onLatestDone: doneLast });
    await settle();
    expect(doneFirst).not.toHaveBeenCalled();
    expect(doneLast).toHaveBeenCalledTimes(1);
  });
});
