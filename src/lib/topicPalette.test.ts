import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { TOPIC_COLORS, contrast, parseHex, topicListFill, topicPalette, topicSkinStyle } from './topicPalette';

const samples = ['#1d9bf0', '#ffff00', '#ff0000', '#00ff00', '#000000', '#ffffff', '#7c3aed', '#f97316'];

describe('topic colours', () => {
  it('offers more than fifty standard colours and none of them repeat', () => {
    expect(TOPIC_COLORS.slice(0, 3)).toEqual(['#000000', '#808080', '#ffffff']);
    expect(TOPIC_COLORS.length).toBeGreaterThan(50);
    expect(new Set(TOPIC_COLORS).size).toBe(TOPIC_COLORS.length);
    for (const color of TOPIC_COLORS) expect(parseHex(color)).not.toBeNull();
  });

  it('keeps words readable on the background, the card and the sent bubble, for any sample', () => {
    for (const color of [...samples, ...TOPIC_COLORS]) {
      const skin = topicPalette(color);
      const bg = parseHex(skin.bg)!;
      const card = parseHex(skin.card)!;
      const own = parseHex(skin.own)!;
      const bar = parseHex(skin.bar)!;
      expect(contrast(bg, parseHex(skin.text)!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(card, parseHex(skin.cardText)!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(own, parseHex(skin.ownText)!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(bar, parseHex(skin.text)!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(bg, parseHex(skin.muted)!)).toBeGreaterThanOrEqual(4.5);
      expect(skin.bg).not.toBe(skin.card);
      expect(skin.bg).not.toBe(skin.bar);
    }
  });

  it('fills a list card with the topic colour and an ink that reads on it', () => {
    expect(topicListFill('#000000')).toEqual({ background: '#000000', color: '#ffffff' });
    expect(topicListFill('#ffffff')).toEqual({ background: '#ffffff', color: '#0a0a0b' });
    for (const color of TOPIC_COLORS) {
      const fill = topicListFill(color);
      expect(fill.background).toBe(color);
      expect(contrast(parseHex(fill.background)!, parseHex(fill.color)!)).toBeGreaterThan(4.4);
    }
  });

  it('gives the chat fields the topic colour itself, and the search field is not a white box', () => {
    const skin = topicSkinStyle('#e11d48');
    expect(skin['--topic-fill']).toBe('#e11d48');
    expect(skin['--topic-fill-ink']).toBe('#ffffff');
    const page = readFileSync('src/pages/ChatGroupPage.tsx', 'utf8');
    // Topic find uses the shared SearchField (filled), not a one-off topic-search input.
    expect(page).toContain('variant="filled"');
    expect(page).toContain('searchMessagesInTopicPlaceholder');
    expect(page).not.toContain('bg-background border border-border rounded-xl px-3 py-1.5');
    const css = readFileSync('src/pages/topicChatSkin.css', 'utf8');
    // Reply bar (and related chrome) mix the topic fill with its ink — never a white box.
    expect(css).toContain('background: color-mix(in srgb, var(--topic-fill) 82%, var(--topic-fill-ink))');
    expect(css).toContain('box-shadow: 0 100px 0 100px var(--topic-bg)');
    expect(css).toContain('min-height: var(--ui-input-height, 38px)');
    expect(css).toContain('border-radius: var(--ui-input-radius, 999px)');
    expect(css).toContain('padding: 0 4px calc(4px + env(safe-area-inset-bottom))');
    expect(css).toContain('max-height: 96px');
    expect(css).toContain('white-space: pre-wrap');
    const index = readFileSync('src/index.css', 'utf8');
    const layered = index.indexOf(':is(input, textarea).chat-message-input');
    expect(layered).toBeGreaterThan(index.indexOf("Panfilo.ai's composer"));
    expect(layered).toBeLessThan(index.indexOf('/* List items */'));
    expect(index).toContain('color-scheme: dark');
    expect(index).toContain('-webkit-appearance: none !important');
    expect(css).toContain('background: transparent');
    expect(css).toMatch(/\.topic-messages \{\s*position: absolute/);
    expect(css).toMatch(/\.topic-composer \{[\s\S]*?background:\s*var\(--imsg-bg\)/);
    expect(css).toMatch(/\.topic-composer \{\s*position: absolute/);
    expect(css).toContain('.topic-photo');
    expect(css).not.toContain('left: 240px');
    expect(css).not.toContain('--topic-page');
    expect(page).toContain("querySelector<HTMLElement>('.org-cover')");
    expect(page).toContain('getBoundingClientRect');
    expect(page).toContain('width: coverBox.width');
    expect(css).toContain('box-shadow: 0 120px 0 0 var(--topic-bg)');
  });

  it('paints black as a dark room and white as a light room', () => {
    const black = topicPalette('#000000');
    const white = topicPalette('#ffffff');
    expect(black.text).toBe('#ffffff');
    expect(white.text).toBe('#0a0a0b');
    expect(contrast(parseHex(black.bg)!, parseHex(white.bg)!)).toBeGreaterThan(4);
  });
});
