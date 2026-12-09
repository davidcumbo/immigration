import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Group/topic message cards must reuse the DM bubble chrome (imsg-*), not the
 * old topic-own / topic-card pills with side avatars.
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

  it('renders imsg-line / imsg-bubble cards (not topic-own message pills)', () => {
    expect(PAGE).toContain("className={cn('imsg-line'");
    expect(PAGE).toContain("'imsg-bubble'");
    expect(PAGE).toContain("'imsg-bubble--out'");
    expect(PAGE).toContain("'imsg-bubble--in'");
    expect(PAGE).toContain('data-tail={isLastInGroup');
    // Side avatar + topic-own/topic-card on the message card are gone.
    expect(PAGE).not.toMatch(/filteredMessages\.map[\s\S]{0,800}topic-own/);
    expect(PAGE).not.toMatch(/filteredMessages\.map[\s\S]{0,1200}h-8 w-8 shrink-0 overflow-hidden rounded-full/);
  });

  it('topic skin wires curl bite to the topic canvas', () => {
    expect(SKIN).toContain('.topic-skin.imsg');
    expect(SKIN).toContain('--imsg-bg: var(--topic-bg)');
  });
});
