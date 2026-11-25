/**
 * Measurement lock for HIMMIH chat cards — values taken from the owner screenshots
 * (1125×2436 refs + tip crop). If the CSS drifts, this fails before Pages ships.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/pages/topicChatSkin.css'), 'utf8');
const page = readFileSync(join(process.cwd(), 'src/pages/ChatGroupPage.tsx'), 'utf8');

describe('HIMMIH chat card measurements (owner screenshots)', () => {
  it('keeps the avatar / gap / radius / pad / type scale from the references', () => {
    expect(css).toMatch(/\.group-msg-avatar[\s\S]*?width:\s*28px/);
    expect(css).toMatch(/\.group-msg-avatar[\s\S]*?height:\s*28px/);
    expect(css).toMatch(/\.group-msg\s*\{[\s\S]*?gap:\s*6px/);
    expect(css).toMatch(/border-radius:\s*18px/);
    expect(css).toMatch(/border-radius:\s*18px 18px 18px 4px/);
    expect(css).toMatch(/border-radius:\s*18px 18px 4px 18px/);
    expect(css).toMatch(/padding:\s*8px 10px 8px 12px/);
    expect(css).toMatch(/\.group-msg-name[\s\S]*?font-size:\s*13px/);
    expect(css).toMatch(/\.group-msg-time[\s\S]*?font-size:\s*11px/);
    expect(css).toMatch(/\.group-msg-card \.topic-message-text[\s\S]*?font-size:\s*15\.5px/);
    expect(css).toMatch(/\.group-msg-react-add[\s\S]*?width:\s*24px/);
    expect(css).toMatch(/\.group-msg-react-add[\s\S]*?height:\s*24px/);
    expect(css).toMatch(/\.group-msg-react-add[\s\S]*?border:\s*0/);
    expect(css).toMatch(/\.group-msg-card[\s\S]*?border:\s*0 !important/);
  });

  it('keeps name and time inside the bubble and the + tip for reactions', () => {
    expect(page).toContain('group-msg-name');
    expect(page).toContain('group-msg-time');
    expect(page).toContain('group-msg-react-add');
    expect(page).toContain('group-msg-react-picker');
    expect(page).toContain('data-cluster');
    expect(page).toContain('MoreVertical');
  });
});
