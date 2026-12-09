import { describe, expect, it, vi } from 'vitest';
import { CLASSIFY_BATCH_LIMIT, runClassifyBatch } from './classifyBatch';

vi.mock('../cache/redisStructures', () => ({
  getPostData: vi.fn(async (_env: unknown, postId: string) => {
    if (postId === 'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb') {
      return { caption: 'Looking for housing near Lisbon university' };
    }
    return {};
  }),
  setPostData: vi.fn(async () => true),
}));

vi.mock('../cache/redis', () => ({
  redisCall: vi.fn(async (_env: unknown, op: (r: unknown) => Promise<unknown>) => {
    const redis = {
      pipeline: () => {
        const cmds: Array<() => unknown> = [];
        return {
          lpop: () => { cmds.push(() => 'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb'); },
          exec: async () => cmds.map((c) => c()),
        };
      },
      rpush: async () => 1,
      lpop: async () => null,
    };
    return { ok: true, value: await op(redis), latencyMs: 1 };
  }),
}));

describe('runClassifyBatch', () => {
  it('exposes a bounded batch size', () => {
    expect(CLASSIFY_BATCH_LIMIT).toBe(20);
  });

  it('classifies one pending post via injected prompt runner', async () => {
    const { setPostData } = await import('../cache/redisStructures');
    const runPrompt = vi.fn(async () => '{"topics":["moradia"],"confidence":0.9}');
    const outcome = await runClassifyBatch({}, { runPrompt });
    expect(outcome.pending).toBeGreaterThan(0);
    expect(outcome.classified).toBe(1);
    expect(runPrompt).toHaveBeenCalled();
    expect(setPostData).toHaveBeenCalledWith(
      {},
      'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb',
      expect.objectContaining({ topics: 'moradia' }),
    );
  });

  it('counts failure when the model returns unparseable text', async () => {
    const runPrompt = vi.fn(async () => 'not-json');
    const outcome = await runClassifyBatch({}, { runPrompt });
    expect(outcome.failed).toBe(1);
    expect(outcome.classified).toBe(0);
  });
});
