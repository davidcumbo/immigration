import { describe, expect, it } from 'vitest';
import { AI_CHAT_POLICY, prepareChatMessages } from './aiClient';

describe('AI chat payload policy', () => {
  it('keeps only recent valid turns and removes client-only ids', () => {
    const input = Array.from({ length: 15 }, (_, index) => ({
      id: 'message-' + index,
      role: (index % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: ' turn-' + index + ' ',
    }));

    const prepared = prepareChatMessages(input);

    expect(prepared).toHaveLength(AI_CHAT_POLICY.maxHistoryMessages);
    expect(prepared[0].content).toBe('turn-3');
    expect(prepared.at(-1)?.content).toBe('turn-14');
    expect(prepared.every((message) => !('id' in message))).toBe(true);
  });

  it('bounds individual and total prompt size', () => {
    const hugeTurns = Array.from({ length: 12 }, () => ({
      role: 'user' as const,
      content: 'x'.repeat(10_000),
    }));

    const prepared = prepareChatMessages(hugeTurns);
    const total = prepared.reduce((sum, message) => sum + message.content.length, 0);

    expect(prepared.every((message) => message.content.length <= AI_CHAT_POLICY.maxMessageCharacters)).toBe(true);
    expect(total).toBeLessThanOrEqual(AI_CHAT_POLICY.maxTotalCharacters);
  });

  it('drops malformed and blank messages', () => {
    const prepared = prepareChatMessages([
      { role: 'user', content: '  valid  ' },
      { role: 'assistant', content: '   ' },
      { role: 'system', content: 'forbidden' } as never,
      { role: 'user', content: 42 } as never,
    ]);

    expect(prepared).toEqual([{ role: 'user', content: 'valid' }]);
  });
});