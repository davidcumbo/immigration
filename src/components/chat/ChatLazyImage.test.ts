import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock: chat photos never auto-fetch the full object. Full bytes load only
 * after THIS viewer taps download (local to the device).
 */
describe('ChatLazyImage — manual download', () => {
  const lazy = readSource('src/components/chat/ChatLazyImage.tsx');
  const css = readSource('src/components/chat/chatLazyImage.css');
  const dm = readSource('src/pages/MessagesPage.tsx');
  const group = readSource('src/pages/ChatGroupPage.tsx');
  const dashboard = readSource('src/pages/Dashboard.tsx');
  const consoleChat = readSource('src/components/console/ConversationMessages.tsx');
  const worker = readSource('worker/index.ts');

  it('gates the full mediaSrc behind a download tap and device memory', () => {
    expect(lazy).toContain('hasChatMediaDownloaded');
    expect(lazy).toContain('markChatMediaDownloaded');
    expect(lazy).toContain('chatMediaLqipUrl');
    expect(lazy).toContain('downloadImage');
    expect(lazy).toContain('imsg-lazy-media__prefetch');
    expect(lazy).toMatch(/isOwn\s*\|\|\s*hasChatMediaDownloaded/);
    expect(css).toContain('.imsg-lazy-media__dl');
    expect(css).toContain('blur(18px');
    // Safari: LQIP is absolute fill with definite width/height (not auto).
    expect(css).toMatch(/\.imsg-lazy-media__lqip \{[^}]*width:\s*100%;[^}]*height:\s*100%;/s);
    expect(css).toContain('aspect-ratio: 3 / 4');
    // Revealed full: width-first, never height:100% in an indefinite wrap.
    expect(css).toMatch(/\.imsg-lazy-media__full[^{]*\{[^}]*height:\s*auto;[^}]*object-fit:\s*contain/s);
    expect(lazy).toContain("['imsg-lazy-media__full', maxHeightClass]");
  });

  it('wires DM, group, dashboard and console bubbles through ChatLazyImage', () => {
    expect(dm).toContain('ChatLazyImage');
    expect(dm).not.toMatch(/msg\.image_url && \([\s\S]{0,120}<img src=\{mediaSrc\(msg\.image_url\)\}/);
    expect(group).toContain('ChatLazyImage');
    expect(group).not.toContain('function ChatImage');
    expect(dashboard).toContain('ChatLazyImage');
    expect(consoleChat).toContain('ChatLazyImage');
    expect(consoleChat).not.toContain('mediaSrc(message.image_url)');
  });

  it('Worker stores a tiny LQIP sibling for chat_images and group-images', () => {
    expect(worker).toContain('storeChatMediaLqip');
    expect(worker).toContain('chat_images');
    expect(worker).toContain('group-images');
    expect(worker).toContain('.lqip.webp');
  });
});
