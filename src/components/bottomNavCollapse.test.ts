import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/**
 * Phone footer: collapsed circular open control bottom-left on every page, expands
 * to the glass pill; page scroll folds it alone; conversation chats leave it off
 * (owner, 2026-12-06). Collapse morphs width right→left into the circle at the
 * same h-11 / bottom-0 level; open control and pill share one glass shell —
 * never a separate ui-control (owner, 2026-12-09).
 */
describe('BottomNav collapsed FAB', () => {
  const nav = read('src/components/Navigation.tsx');
  const app = read('src/App.tsx');
  const bottom = () => nav.slice(nav.indexOf('export function BottomNav'));

  it('starts collapsed with a bottom-left open control and expands the pill', () => {
    const src = bottom();
    const end = src.indexOf('/** One row of the desktop rail');
    const footer = end === -1 ? src : src.slice(0, end);
    expect(nav).toContain('const [expanded, setExpanded] = useState(false);');
    expect(nav).toContain("t('footerNavOpen')");
    expect(nav).toContain("t('footerNavClose')");
    expect(nav).toContain('absolute bottom-0 left-3');
    expect(nav).toContain('absolute inset-0 grid h-11 w-11 place-items-center bg-transparent');
    expect(nav).toContain('expandFooter');
    expect(nav).toContain('collapseFooter');
    // One glass shell for collapsed + expanded — not a separate opaque control.
    expect(footer).toContain("'ui-glass-float ui-glass-float--liquid'");
    expect(footer).not.toMatch(/className=["'][^"']*ui-control/);
    expect(footer).not.toMatch(/className=\{[^}]*ui-control/);
  });

  it('morphs width from the left so collapse clips right→left into the FAB', () => {
    const src = bottom();
    expect(src).toContain('overflow-hidden rounded-full');
    expect(src).toContain("transformOrigin: 'left center'");
    expect(src).toContain('footerCollapsedWidth');
    expect(src).toContain('footerNavExpanded');
    expect(src).toContain("animate={{ width: expanded ? footerShellExpanded : footerCollapsedWidth }}");
    // Pill stays mounted (absolute) so the shell can clip it.
    expect(src).toContain('absolute left-0 top-0 h-11 flex items-center justify-around');
  });

  it('expand/collapse blur footer focus so the feed scroll position is left alone', () => {
    const src = bottom();
    const end = src.indexOf('/** One row of the desktop rail');
    const footer = end === -1 ? src : src.slice(0, end);
    expect(footer).toContain('blurFooterFocus');
    expect(footer).toContain('focus({ preventScroll: true })');
    expect(footer).toContain('openBtnRef.current?.blur()');
    // Open control stays mounted (hidden when expanded) — unmounting mid-tap scrolled the feed.
    expect(footer).toContain('expanded && \'pointer-events-none opacity-0\'');
    expect(footer).not.toContain('window.scrollTo');
  });

  it('auto-collapses on page scroll without a full-screen backdrop that blocks it', () => {
    const src = bottom();
    expect(src).toContain("addEventListener('scroll'");
    expect(src).toContain("addEventListener('touchmove'");
    expect(src).toContain("addEventListener('wheel'");
    // Backdrop used to cover -top-[100vh] and eat the scroll that should fold the pill.
    expect(src).not.toContain('-top-[100vh]');
  });

  it('hides only for conversation chats (DM id / topic), not the whole messages or group mast', () => {
    expect(app).toContain('isConversationChat');
    expect(app).toContain("searchParams.has('id')");
    expect(app).toContain("searchParams.has('topic')");
    expect(app).toContain("(isConversationChat || isJourneyPanfiloStage) ? 'hidden' : 'block'");
    expect(app).not.toMatch(
      /isChatOpenOnMobile \|\| isImmersiveTopRoute \|\| isMessagesRoute/,
    );
  });

  it('BottomNav no longer blanks Shorts — the collapsed FAB is allowed there', () => {
    const src = bottom();
    expect(src).not.toContain("if (location.pathname.startsWith('/shorts')) return null;");
    expect(src).toContain('footerNavOpen');
  });
});
