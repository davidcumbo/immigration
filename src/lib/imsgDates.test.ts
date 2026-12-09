import { describe, expect, it } from 'vitest';
import { imsgChatSeparator, imsgInboxDate } from './imsgDates';

describe('imsgDates', () => {
  it('formats today separators with the clock', () => {
    const now = new Date();
    now.setHours(16, 27, 0, 0);
    const label = imsgChatSeparator(now.toISOString(), 'pt-PT', 'Hoje');
    expect(label.startsWith('Hoje,')).toBe(true);
  });

  it('inbox date is the clock for today', () => {
    const now = new Date();
    now.setHours(9, 5, 0, 0);
    const label = imsgInboxDate(now.toISOString(), 'pt-PT', 'Ontem');
    expect(label).toMatch(/\d/);
    expect(label).not.toBe('Ontem');
  });
});
