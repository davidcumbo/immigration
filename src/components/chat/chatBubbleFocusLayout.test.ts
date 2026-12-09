import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner goal: long-press focus chrome must match the reference stack —
 * pill → air → bubble → air → wider frosted sheet.
 */
describe('chat bubble focus layout vs reference', () => {
  const menu = readSource('src/components/chat/ChatBubbleFocusMenu.tsx');
  const css = readSource('src/components/chat/chatBubbleFocus.css');

  it('uses tight gaps and centres the stack with a safe screen inset', () => {
    expect(menu).toMatch(/PILL_TO_BUBBLE_GAP\s*=\s*14/);
    expect(menu).toMatch(/BUBBLE_TO_MENU_GAP\s*=\s*14/);
    expect(css).toMatch(/\.imsg-msg-focus__chrome \{[\s\S]*gap:\s*14px/);
    expect(css).toMatch(/\.imsg-line--focus \.imsg-reactions \{[\s\S]*display:\s*none/);
    expect(css).toMatch(/\.imsg-line--focus \.imsg-more \{[\s\S]*display:\s*none/);
    expect(menu).toMatch(/FRAME_INSET\s*=\s*36/);
    expect(menu).toMatch(/MENU_OVERSHOOT\s*=\s*18/);
    expect(menu).toMatch(/CHROME_MIN_WIDTH\s*=\s*248/);
    expect(menu).toContain('chromeWidth');
    expect(menu).toContain('--imsg-focus-dx');
    expect(menu).toContain("data-imsg-focus");
    expect(menu).toContain('imsg-react-bar__more');
    expect(css).toMatch(/\.imsg-line--focus \{[\s\S]*translateX\(var\(--imsg-focus-dx/);
    expect(css).toMatch(/\[data-imsg-focus='true'\][\s\S]*overflow-x:\s*visible/);
  });

  it('paints pill and sheet with the chat bubble colour, keeps the tail, and one separator', () => {
    expect(css).toMatch(/\.imsg-react-bar,[\s\S]*\.imsg-msg-menu \{[\s\S]*--imsg-in/);
    expect(css).toMatch(/\[data-outgoing='true'\][\s\S]*\.imsg-react-bar[\s\S]*--imsg-out/);
    expect(css).toMatch(/\.imsg-react-bar,[\s\S]*\.imsg-msg-menu \{[\s\S]*backdrop-filter:\s*blur/);
    expect(css).toMatch(/\.imsg-msg-menu \{[\s\S]*border-radius:\s*20px/);
    expect(css).toMatch(/\.imsg-msg-menu \{[\s\S]*margin-top:\s*0/);
    expect(css).toMatch(/\.imsg-line--focus \.imsg-bubble:not\(\.imsg-bubble--media\) \{[\s\S]*overflow:\s*visible/);
    expect(css).not.toMatch(/\.imsg-line--focus \.imsg-bubble\[data-tail='true'\]::before[\s\S]*display:\s*none/);
    expect(css).toMatch(/\.imsg-msg-menu__row \{[\s\S]*border-bottom:\s*0/);
    expect(css).toMatch(/\.imsg-msg-menu__row--sep \{[\s\S]*border-top:/);
    expect(css).toMatch(/\.imsg-react-bar \{[\s\S]*width:\s*max-content/);
    expect(css).toMatch(/\.imsg-react-bar \{[\s\S]*border-radius:\s*999px/);
  });
});
