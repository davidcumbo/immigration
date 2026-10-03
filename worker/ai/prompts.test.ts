import { describe, expect, it } from 'vitest';
import { ASSISTANT_PROMPTS, isAssistantId, resolveAssistantPrompt } from './prompts';
import { AI_SERVER_SAFETY_RULES } from './safety';

describe('server-owned prompt registry', () => {
  it('resolves every registered assistant with the server rules first and a version', () => {
    for (const id of Object.keys(ASSISTANT_PROMPTS)) {
      const resolved = resolveAssistantPrompt(id);
      expect(resolved, id).not.toBeNull();
      expect(resolved!.system.startsWith(AI_SERVER_SAFETY_RULES)).toBe(true);
      expect(resolved!.promptVersion).toMatch(new RegExp(`^${id}@\\d+$`));
    }
  });

  it('resolves nothing a client could invent', () => {
    for (const id of ['', 'admin', '__proto__', 'constructor', 'toString', 'general ', 42, null, undefined, { id: 'general' }]) {
      expect(resolveAssistantPrompt(id), String(id)).toBeNull();
      expect(isAssistantId(id)).toBe(false);
    }
  });

  it('is frozen, so no code path can rewrite a prompt at runtime', () => {
    expect(Object.isFrozen(ASSISTANT_PROMPTS)).toBe(true);
    expect(Object.isFrozen(ASSISTANT_PROMPTS.general)).toBe(true);
  });
});
