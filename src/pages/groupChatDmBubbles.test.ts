import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Group/topic message cards reuse DM bubble chrome, with multi-party extras:
 * coloured name inside the card header, face on the inbound curl.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const SKIN = readSource('src/pages/topicChatSkin.css');

describe('group chat DM bubbles', () => {
  it('hosts imsg tokens on the topic room and messages list', () => {
    expect(PAGE).toContain("import './messagesIos.css'");
    expect(PAGE).toContain('imsgChatSeparator');
    expect(PAGE).toContain("'topic-skin imsg fixed");
    expect(PAGE).toContain('topic-messages imsg-messages');
  });

  it('renders imsg-line / imsg-bubble cards with inbound face + headed name', () => {
    expect(PAGE).toContain("'imsg-line'");
    expect(PAGE).toContain("'imsg-bubble'");
    expect(PAGE).toContain("'imsg-bubble--out'");
    expect(PAGE).toContain("'imsg-bubble--in'");
    expect(PAGE).toContain('data-tail={isLastInGroup');
    expect(PAGE).toContain('imsg-face');
    expect(PAGE).toContain('imsg-bubble-head');
    expect(PAGE).toContain('imsg-bubble-time');
    expect(PAGE).toContain('chatSenderNameColor');
    expect(PAGE).not.toMatch(/filteredMessages\.map[\s\S]{0,800}topic-own/);
  });

  it('opens a focus menu with reaction pill above and actions under the bubble', () => {
    expect(PAGE).toContain('GroupMessageFocusMenu');
    expect(PAGE).toContain('imsg-line--focus');
    expect(PAGE).toContain('imsg-react-bar');
    expect(PAGE).toContain('imsg-msg-menu');
    expect(PAGE).not.toContain('ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden text-foreground');
    expect(SKIN).toContain('.imsg-msg-focus');
    expect(SKIN).toContain('.imsg-react-bar');
    expect(SKIN).toContain('.imsg-msg-menu__row--danger');
    // Long messages clamp with ellipsis while options are open.
    expect(SKIN).toContain('-webkit-line-clamp: 5');
    expect(SKIN).toContain('text-overflow: ellipsis');
  });

  it('topic skin wires curl bite, face, coloured header, nested reply, and in-bubble time', () => {
    expect(SKIN).toContain('.topic-skin.imsg');
    expect(SKIN).toContain('--imsg-bg: var(--topic-bg)');
    expect(SKIN).toContain('.imsg-face');
    expect(SKIN).toContain('.imsg-bubble-head');
    expect(SKIN).toContain('.imsg-bubble-reply');
    expect(SKIN).toContain('.imsg-bubble-time');
    expect(PAGE).toContain('imsg-bubble-reply');
  });
});
