import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Group/topic message cards reuse DM bubble chrome, with multi-party extras:
 * coloured name inside the card header, face on the inbound curl.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const SKIN = readSource('src/pages/topicChatSkin.css');
const FOCUS = readSource('src/components/chat/chatBubbleFocus.css');
const FOCUS_MENU = readSource('src/components/chat/ChatBubbleFocusMenu.tsx');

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
    expect(PAGE).toMatch(/data-tail=\{isLastInGroup && !isMediaOnly\}/);
    expect(PAGE).toContain('imsg-face');
    expect(PAGE).toContain('imsg-bubble-head');
    expect(PAGE).toContain('imsg-bubble-time');
    expect(PAGE).toContain('chatSenderNameColor');
    expect(PAGE).not.toMatch(/filteredMessages\.map[\s\S]{0,800}topic-own/);
  });

  it('opens a focus menu with reaction pill above and actions under the bubble', () => {
    expect(PAGE).toContain('ChatBubbleFocusMenu');
    expect(PAGE).toContain('imsg-line--focus');
    expect(PAGE).toContain('MESSAGE_REACTIONS');
    expect(PAGE).not.toContain('ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden text-fix');
    expect(FOCUS_MENU).toContain('imsg-react-bar');
    expect(FOCUS_MENU).toContain('imsg-react-bar__more');
    expect(FOCUS_MENU).toContain('FRAME_INSET');
    expect(FOCUS_MENU).toContain('imsg-line--lifted');
    expect(FOCUS_MENU).toContain('imsg-msg-menu');
    expect(PAGE).toContain('onMoreReactions');
    expect(PAGE).toContain("key: 'more'");
    expect(FOCUS).toContain('.imsg-msg-focus');
    expect(FOCUS).toContain('.imsg-react-bar');
    expect(FOCUS).toContain('.imsg-msg-menu__row--danger');
    expect(FOCUS).toContain('.imsg-msg-menu__row--sep');
    expect(FOCUS).toMatch(/backdrop-filter:\s*blur/);
    /* Focus keeps the real idle card — no clamp; curl fully hidden (no bite shard). */
    expect(FOCUS).not.toContain('-webkit-line-clamp: 5');
    expect(FOCUS).toMatch(
      /\[data-tail='true'\]::before,\s*\n\.imsg-line--focus \.imsg-bubble\[data-tail='true'\]::after \{[\s\S]*display:\s*none\s*!important/,
    );
    expect(FOCUS).not.toMatch(/mask-image:\s*radial-gradient/);
    expect(FOCUS).toContain('text-overflow: ellipsis');
  });

  it('topic skin wires curl bite, face, coloured header; reply/time live in shared focus CSS', () => {
    expect(SKIN).toContain('.topic-skin.imsg');
    expect(SKIN).toContain('--imsg-bg: var(--topic-bg)');
    /* Beat :root[data-theme='light'] .imsg so the curl bite is never white on a topic. */
    expect(SKIN).toContain(":root[data-theme='light'] .topic-skin.imsg");
    expect(SKIN).toContain(":root[data-mode='pink'] .topic-skin.imsg");
    /* Inbound cards follow the topic room — not account light/dark white. */
    expect(SKIN).toMatch(/--imsg-in:\s*color-mix\(in srgb,\s*var\(--topic-text\)/);
    expect(SKIN).toContain('--imsg-in-fg: var(--topic-text)');
    expect(SKIN).toContain('.imsg-face');
    expect(SKIN).toContain('.imsg-bubble-head');
    expect(FOCUS).toContain('.imsg-bubble-reply');
    expect(FOCUS).toContain('.imsg-bubble-time');
    expect(FOCUS).toContain('imsg-line--lifted');
    expect(PAGE).toContain('imsg-bubble-reply');
  });

  it('every chat list paints --imsg-bg so the curl bite matches the canvas', () => {
    const IOS = readSource('src/pages/messagesIos.css');
    /* DM / support: list canvas = bite colour. */
    expect(IOS).toMatch(/\.imsg-messages \{[\s\S]*?background:\s*var\(--imsg-bg\)/);
    expect(IOS).toMatch(
      /\.imsg-line--(?:in|out) \.imsg-bubble\[data-tail='true'\]::after \{[^}]*background:\s*var\(--imsg-bg\)/,
    );
    /* Topic / group: same token (topic-bg via --imsg-bg), not a bare --topic-bg. */
    expect(SKIN).toMatch(/\.topic-skin \.topic-messages \{[\s\S]*?background:\s*var\(--imsg-bg\)/);
  });
});
