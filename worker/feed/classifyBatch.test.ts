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
  it('exposes a pop batch of 100 with AI chunks of 20', async () => {
    const { CLASSIFY_AI_CHUNK } = await import('./classifyBatch');
    expect(CLASSIFY_BATCH_LIMIT).toBe(100);
    expect(CLASSIFY_AI_CHUNK).toBe(20);
  });

  it('classifies pending posts in AI chunks (2 ids → one chunk call)', async () => {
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

  it('falls back to Level-2 / noticia without re-queue when model JSON is unusable', async () => {
    const { setPostData } = await import('../cache/redisStructures');
    const runPrompt = vi.fn(async () => 'not-json');
    const outcome = await runClassifyBatch({}, { runPrompt });
    expect(outcome.aiCalls).toBe(1);
    expect(outcome.failed).toBe(0);
    expect(outcome.classified).toBe(2);
    // ID_A caption has housing keywords → moradia; ID_B has no keyword → noticia@0.3
    expect(setPostData).toHaveBeenCalledWith({}, ID_A, expect.objectContaining({ topics: 'moradia' }));
    expect(setPostData).toHaveBeenCalledWith({}, ID_B, expect.objectContaining({ topics: 'noticia' }));
  });

  it('builds a batch prompt and parses the JSON array', () => {
    const prompt = classifyBatchPrompt([{ id: ID_A, text: 'hello' }]);
    expect(prompt).toContain('JSON array');
    expect(prompt).toContain(ID_A);
    const parsed = parseClassifyBatchJson(`[{"id":"${ID_A}","topics":["humor"],"confidence":0.7}]`);
    expect(parsed).toEqual([{ id: ID_A, topics: ['humor'], confidence: 0.7 }]);
  });
});
