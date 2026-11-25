/**
 * Measurement lock for HIMMIH chat cards — values locked to owner card
 * Image_20261125_185855_609 (@3x: avatar 28, gap 8, body 15.5/1.4, pad 10×12×8×12, SVG tail).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/pages/topicChatSkin.css'), 'utf8');
const page = readFileSync(join(process.cwd(), 'src/pages/ChatGroupPage.tsx'), 'utf8');

describe('HIMMIH chat card measurements (owner card Image_20261125_185855_609)', () => {
  it('keeps the avatar / gap / radius / pad / type scale from the reference', () => {
    expect(css).toMatch(/\.group-msg-avatar[\s\S]*?width:\s*28px/);
    expect(css).toMatch(/\.group-msg-avatar[\s\S]*?height:\s*28px/);
    expect(css).toMatch(/\.group-msg\s*\{[\s\S]*?gap:\s*8px/);
    expect(css).toMatch(/border-radius:\s*18px/);
    expect(css).toMatch(/border-radius:\s*18px 18px 18px 4px/);
    expect(css).toMatch(/border-radius:\s*18px 18px 4px 18px/);
    expect(css).toMatch(/padding:\s*10px 12px 8px 12px/);
    expect(css).toMatch(/\.group-msg-name[\s\S]*?font-size:\s*13px/);
    expect(css).toMatch(/\.group-msg-time[\s\S]*?font-size:\s*11px/);
    expect(css).toMatch(/\.group-msg-card \.topic-message-text[\s\S]*?font-size:\s*15\.5px/);
    expect(css).toMatch(/\.group-msg-card \.topic-message-text[\s\S]*?line-height:\s*1\.4/);
    expect(css).toMatch(/\.group-msg-tail\s*\{/);
    expect(css).toMatch(/\.group-msg-react-add[\s\S]*?width:\s*22px/);
    expect(css).toMatch(/\.group-msg-react-add[\s\S]*?height:\s*22px/);
    expect(css).toMatch(/\.group-msg-react-add[\s\S]*?border:\s*0/);
    expect(css).toMatch(/\.group-msg-card[\s\S]*?border:\s*0 !important/);
  });

  it('keeps name and time inside the bubble, SVG tail, ⋮ and the + tip', () => {
    expect(page).toContain('group-msg-name');
    expect(page).toContain('group-msg-time');
    expect(page).toContain('group-msg-tail');
    expect(page).toContain('group-msg-react-add');
    expect(page).toContain('group-msg-react-picker');
    expect(page).toContain('data-cluster');
    expect(page).toContain('MoreVertical');
    expect(page).toContain('h-7 w-7');
  });
});
