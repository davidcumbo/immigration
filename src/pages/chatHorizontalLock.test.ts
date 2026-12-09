import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Owner lock: chat threads (DM + group topic) must never pan sideways.
 * Absolute chrome (`.imsg-more` at ±34px, curl tails) used to widen
 * scrollWidth under `overflow-y: auto`, so a finger could drag the whole
 * list off-centre — clipped inbound bubbles and “…” floating in the middle.
 */
describe('chat threads never pan horizontally', () => {
  it('DM message list clips x overflow and only allows vertical touch pan', () => {
    const css = readSource('src/pages/messagesIos.css');
    expect(css).toMatch(/\.imsg-messages \{[\s\S]*?overflow-x:\s*hidden;[\s\S]*?overflow-x:\s*clip;/);
    expect(css).toMatch(/\.imsg-messages \{[\s\S]*?overflow-y:\s*auto;/);
    expect(css).toMatch(/\.imsg-messages \{[\s\S]*?overscroll-behavior-x:\s*none;/);
    expect(css).toMatch(/\.imsg-messages \{[\s\S]*?touch-action:\s*pan-y;/);
    expect(css).toMatch(/\.imsg-chat \{[\s\S]*?overflow-x:\s*clip;/);
    expect(css).toMatch(/\.imsg-chat \{[\s\S]*?touch-action:\s*pan-y;/);
  });

  it('group topic room and message list use the same horizontal lock', () => {
    const skin = readSource('src/pages/topicChatSkin.css');
    expect(skin).toMatch(/\.topic-skin \{[\s\S]*?overflow-x:\s*clip;/);
    expect(skin).toMatch(/\.topic-skin \{[\s\S]*?touch-action:\s*pan-y;/);
    expect(skin).toMatch(/\.topic-skin \.topic-messages\.imsg-messages \{[\s\S]*?overflow-x:\s*clip;/);
    expect(skin).toMatch(/\.topic-skin \.topic-messages\.imsg-messages \{[\s\S]*?touch-action:\s*pan-y;/);
    expect(skin).toMatch(/\.topic-skin \.topic-messages\.imsg-messages \{[\s\S]*?overscroll-behavior-x:\s*none;/);
  });
});
