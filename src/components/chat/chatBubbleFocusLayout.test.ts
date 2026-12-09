import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner goal: long-press focus chrome must match the reference stack —
 * pill → air → REAL bubble → air → wider sheet. The bubble is the same
 * card the member sent (messagesIos.css curl included), never a redraw.
 */
describe('chat bubble focus layout vs reference', () => {
  const menu = readSource('src/components/chat/ChatBubbleFocusMenu.tsx');
  const css = readSource('src/components/chat/chatBubbleFocus.css');
  const idle = readSource('src/pages/messagesIos.css');

  it('uses even gaps, stepped widths, and centres the stack with a safe inset', () => {
    expect(menu).toMatch(/PILL_TO_BUBBLE_GAP\s*=\s*16/);
    expect(menu).toMatch(/BUBBLE_TO_MENU_GAP\s*=\s*16/);
    expect(css).toMatch(/\.imsg-msg-focus__chrome \{[\s\S]*gap:\s*16px/);
    /* Whole stack centred so the card sits between emoji and menu. */
    expect(menu).toMatch(/chromeTop\s*=\s*\(fr\.height\s*-\s*stackH\)\s*\/\s*2/);
    expect(css).toMatch(/\.imsg-line--focus\.imsg-line--lifted \{[\s\S]*z-index:\s*61/);
    expect(css).toMatch(/\.imsg-line--focus \.imsg-reactions \{[\s\S]*display:\s*none/);
    expect(css).toMatch(/\.imsg-line--focus \.imsg-more \{[\s\S]*display:\s*none/);
    expect(menu).toMatch(/FRAME_INSET\s*=\s*59/);
    expect(menu).toMatch(/RIGHT_INSET\s*=\s*4/);
    expect(menu).toMatch(/PILL_OVERSHOOT\s*=\s*68/);
    expect(menu).toMatch(/MENU_UNDERSHOOT\s*=\s*22/);
    expect(menu).toMatch(/MENU_MIN_WIDTH\s*=\s*280/);
    expect(menu).toMatch(/CHROME_MIN_WIDTH\s*=\s*300/);
    /* Short bubbles still get a readable sheet (not bubble−undershoot alone). */
    expect(menu).toMatch(/preferredMenu\s*=\s*Math\.max\(br\.width\s*-\s*MENU_UNDERSHOOT,\s*MENU_MIN_WIDTH\)/);
    expect(menu).toContain('menuWidth');
    expect(menu).toContain('flex-start');
    /* Left-aligned column — pill may overshoot right, not centred. */
    expect(menu).toMatch(/let chromeLeft\s*=\s*FRAME_INSET/);
    expect(menu).toContain('RIGHT_INSET');
    /* Chrome stacks above the bubble so options are never covered. */
    expect(css).toMatch(/\.imsg-msg-focus__chrome \{[\s\S]*z-index:\s*60/);
    expect(css).toMatch(/\.imsg-msg-focus__dim \{[\s\S]*z-index:\s*50/);
    expect(css).toMatch(/\.imsg-line--focus \{[\s\S]*z-index:\s*55/);
    /* Focus root must NOT trap chrome under the bubble's stacking context. */
    const focusRoot = css.match(/\.imsg-msg-focus \{([^}]+)\}/)?.[1] ?? '';
    expect(focusRoot).not.toMatch(/z-index:/);
    expect(menu).toMatch(/REACT_BAR_H\s*=\s*42/);
    expect(menu).toContain('chromeWidth');
    expect(menu).toContain("data-imsg-focus");
    expect(menu).toContain('imsg-react-bar__more');
    /* Real card rises out of the scroller (fixed) into the chrome slot. */
    expect(menu).toContain("imsg-line--lifted");
    expect(menu).toContain('data-imsg-focus-spacer');
    expect(menu).toMatch(/querySelector\('\.imsg-line'\)/);
    expect(css).toMatch(/\.imsg-line--focus\.imsg-line--lifted \{[\s\S]*position:\s*fixed/);
    expect(css).toMatch(/\[data-imsg-focus='true'\][\s\S]*overflow-x:\s*visible/);
    /* Options open → no background scroll / pan / bubble hits. */
    expect(menu).toContain("acquireScrollLock('ChatBubbleFocusMenu')");
    expect(menu).toMatch(/addEventListener\('wheel',\s*blockFrameScroll/);
    expect(menu).toMatch(/addEventListener\('touchmove',\s*blockFrameScroll/);
    expect(menu).toMatch(/\.imsg-messages,\s*\.topic-messages/);
    expect(css).toMatch(/\.imsg-line--focus \{[\s\S]*pointer-events:\s*none/);
    expect(css).toMatch(/\[data-imsg-focus='true'\][\s\S]*touch-action:\s*none/);
    expect(css).toMatch(/\[data-imsg-focus='true'\][\s\S]*overscroll-behavior:\s*none/);
  });

  it('keeps the real idle message card in focus — no redraw of curl, radius, or body', () => {
    /* Curl lives only in messagesIos.css (wedge + page bite). */
    expect(idle).toMatch(
      /\.imsg-line--out \.imsg-bubble\[data-tail='true'\]::before \{[\s\S]*border-bottom-left-radius:\s*16px\s*14px/,
    );
    expect(idle).toMatch(
      /\.imsg-line--out \.imsg-bubble\[data-tail='true'\]::after \{[\s\S]*--imsg-bg/,
    );
    /* Focus kills wedge + page-bite — no curl shard over the frosted dim. */
    expect(css).toMatch(
      /\.imsg-line--focus \.imsg-bubble\[data-tail='true'\]::before,\s*\n\.imsg-line--focus \.imsg-bubble\[data-tail='true'\]::after \{[\s\S]*display:\s*none\s*!important/,
    );
    expect(css).toMatch(
      /\.imsg-line--focus \.imsg-bubble\[data-tail='true'\]::before,\s*\n\.imsg-line--focus \.imsg-bubble\[data-tail='true'\]::after \{[\s\S]*content:\s*none\s*!important/,
    );
    expect(css).not.toMatch(
      /\.imsg-line--focus\.imsg-line--out \.imsg-bubble\[data-tail='true'\]::before \{[\s\S]*mask-image:\s*radial-gradient/,
    );
    expect(css).not.toContain('background: #000000');
    /* Focus must not restyle the bubble face (radius / shadow / clamp / time). */
    const focusBubbleRule =
      css.match(
        /\.imsg-line--focus,\s*\n\.imsg-line--focus \.imsg-stack,\s*\n\.imsg-line--focus \.imsg-bubble:not\(\.imsg-bubble--media\) \{([^}]+)\}/,
      )?.[1] ?? '';
    expect(focusBubbleRule).toMatch(/overflow:\s*visible/);
    expect(focusBubbleRule).not.toMatch(/border-radius:/);
    expect(focusBubbleRule).not.toMatch(/box-shadow:/);
    expect(focusBubbleRule).not.toMatch(/max-height:/);
    expect(css).not.toContain('-webkit-line-clamp: 5');
    expect(css).not.toContain('.imsg-line--focus .imsg-bubble-time');
    expect(css).not.toContain(
      ".imsg-line--focus.imsg-line--out .imsg-bubble[data-tail='true']:not(.imsg-bubble--media)",
    );
  });

  it('paints pill and sheet with the solid theme accent and one separator', () => {
    const chromeFill = css.match(
      /\.imsg-react-bar,\s*\n\.imsg-msg-menu \{([^}]+)\}/,
    )?.[1];
    expect(chromeFill).toBeTruthy();
    expect(chromeFill).toMatch(
      /background:\s*var\(--imsg-out,\s*var\(--color-accent/,
    );
    expect(chromeFill).toMatch(
      /color:\s*var\(--imsg-out-fg,\s*var\(--color-accent-foreground/,
    );
    // Solid theme fill — no translucent mix / backdrop that darkens the card.
    expect(chromeFill).not.toMatch(/background:\s*color-mix/);
    expect(chromeFill).not.toMatch(/backdrop-filter:/);
    expect(chromeFill).not.toMatch(/--imsg-focus-fill/);
    expect(css).toMatch(/\.imsg-msg-menu \{[\s\S]*border-radius:\s*24px/);
    expect(css).toMatch(/\.imsg-msg-menu \{[\s\S]*margin-top:\s*0/);
    expect(css).toMatch(/\.imsg-msg-menu__row \{[\s\S]*min-height:\s*42px/);
    expect(css).toMatch(/\.imsg-msg-menu__row \{[\s\S]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.imsg-msg-menu__row > span \{[\s\S]*text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.imsg-msg-menu__row \{[\s\S]*border-bottom:\s*0/);
    expect(css).toMatch(/\.imsg-msg-menu__row--sep \{[\s\S]*border-top:/);
    expect(css).toMatch(/\.imsg-react-bar \{[\s\S]*width:\s*100%/);
    expect(css).toMatch(/\.imsg-react-bar \{[\s\S]*justify-content:\s*space-evenly/);
    expect(css).toMatch(/\.imsg-react-bar \{[\s\S]*min-height:\s*42px/);
    expect(css).toMatch(/\.imsg-react-bar \{[\s\S]*border-radius:\s*999px/);
  });
});

describe('chat bubble focus keeps the real idle tail', () => {
  it('uses the same data-tail rule as idle on DM and group — never invents a curl', () => {
    const dm = readSource('src/pages/MessagesPage.tsx');
    const group = readSource('src/pages/ChatGroupPage.tsx');
    expect(dm).toMatch(/data-tail=\{isLastInGroup && !isMediaOnly\}/);
    expect(group).toMatch(/data-tail=\{isLastInGroup && !isMediaOnly\}/);
    expect(dm).not.toMatch(/data-tail=\{\(isLastInGroup \|\| isMenuOpen\)/);
    expect(group).not.toMatch(/data-tail=\{\(isLastInGroup \|\| isMenuOpen\)/);
  });
});
