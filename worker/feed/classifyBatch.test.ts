import { describe, expect, it, vi } from 'vitest';
import { CLASSIFY_BATCH_LIMIT, classifyBatchPrompt, parseClassifyBatchJson, runClassifyBatch } from './classifyBatch';

const ID_A = 'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb';
const ID_B = 'bbbbbbbb-2222-4222-8222-cccccccccccc';

vi.mock('../cache/redisStructures', () => ({
  getPostData: vi.fn(async (_env: unknown, postId: string) => {
    if (postId === ID_A) return { caption: 'Looking for housing near Lisbon university' };
    if (postId === ID_B) return { caption: 'Hoje foi um dia louco' };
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
          lpop: () => {
            cmds.push(() => (cmds.length === 0 ? ID_A : cmds.length === 1 ? ID_B : null));
          },
          exec: async () => {
            // First two pops return A/B, rest null — simulate a 2-item pending list.
            return [ID_A, ID_B, ...Array.from({ length: 98 }, () => null)];
          },
        };
      },
      rpush: async () => 1,
      lpop: async () => null,
    };
    return { ok: true, value: await op(redis), latencyMs: 1 };
  }),
}));

describe('runClassifyBatch', () => {
  it('exposes a batch size of 100 (one AI call covers the whole batch)', () => {
    expect(CLASSIFY_BATCH_LIMIT).toBe(100);
  });

  it('classifies many pending posts with exactly ONE prompt call', async () => {
    const { setPostData } = await import('../cache/redisStructures');
    const runPrompt = vi.fn(async (prompt: string) => {
      expect(prompt).toContain(ID_A);
      expect(prompt).toContain(ID_B);
      return JSON.stringify([
        { id: ID_A, topics: ['moradia'], confidence: 0.9 },
        { id: ID_B, topics: ['humor'], confidence: 0.55 },
      ]);
    });
    const outcome = await runClassifyBatch({}, { runPrompt });
    expect(outcome.pending).toBe(2);
    expect(outcome.classified).toBe(2);
    expect(outcome.aiCalls).toBe(1);
    expect(runPrompt).toHaveBeenCalledTimes(1);
    expect(setPostData).toHaveBeenCalledWith({}, ID_A, expect.objectContaining({ topics: 'moradia' }));
    expect(setPostData).toHaveBeenCalledWith({}, ID_B, expect.objectContaining({ topics: 'humor' }));
  });

  it('counts failure when the model returns unparseable text (still one AI call)', async () => {
    const runPrompt = vi.fn(async () => 'not-json');
    const outcome = await runClassifyBatch({}, { runPrompt });
    expect(outcome.aiCalls).toBe(1);
    expect(outcome.failed).toBe(2);
    expect(outcome.classified).toBe(0);
  });

  it('builds a batch prompt and parses the JSON array', () => {
    const prompt = classifyBatchPrompt([{ id: ID_A, text: 'hello' }]);
    expect(prompt).toContain('JSON array');
    expect(prompt).toContain(ID_A);
    const parsed = parseClassifyBatchJson(`[{"id":"${ID_A}","topics":["humor"],"confidence":0.7}]`);
    expect(parsed).toEqual([{ id: ID_A, topics: ['humor'], confidence: 0.7 }]);
  });
});
