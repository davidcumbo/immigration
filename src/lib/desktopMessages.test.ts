import { describe, expect, it } from 'vitest';
import { getSameOriginMessagesTarget } from './desktopMessages';

describe('desktop messages navigation', () => {
  const origin = 'https://immitrip.com';

  it('keeps a same-origin messages deep link and its safe query string', () => {
    expect(getSameOriginMessagesTarget('/messages?type=user&id=abc', origin))
      .toBe('/messages?type=user&id=abc');
  });

  it('does not intercept other routes or external origins', () => {
    expect(getSameOriginMessagesTarget('/profile', origin)).toBeNull();
    expect(getSameOriginMessagesTarget('https://example.com/messages', origin)).toBeNull();
  });
});
