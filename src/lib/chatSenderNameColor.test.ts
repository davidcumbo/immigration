import { describe, expect, it } from 'vitest';
import { chatSenderNameColor } from './chatSenderNameColor';

describe('chatSenderNameColor', () => {
  it('is stable for the same sender', () => {
    expect(chatSenderNameColor('user-a', false)).toBe(chatSenderNameColor('user-a', false));
    expect(chatSenderNameColor('user-a', true)).toBe(chatSenderNameColor('user-a', true));
  });

  it('spreads neighbouring senders across the palette', () => {
    const dark = new Set(Array.from({ length: 30 }, (_, i) => chatSenderNameColor(`u-${i}`, false)));
    const light = new Set(Array.from({ length: 30 }, (_, i) => chatSenderNameColor(`u-${i}`, true)));
    expect(dark.size).toBeGreaterThan(1);
    expect(light.size).toBeGreaterThan(1);
  });

  it('never uses yellow or gold', () => {
    for (let i = 0; i < 40; i += 1) {
      const c = chatSenderNameColor(`id-${i}`, false).toLowerCase();
      expect(c).not.toMatch(/#f[f5][ed].{3}|#ffd|#ffc|#eab|#fbbf/);
    }
  });
});
