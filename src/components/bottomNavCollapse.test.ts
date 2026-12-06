import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/**
 * Phone footer: collapsed circular FAB bottom-left on every page, expands to the
 * glass pill; page scroll folds it alone; conversation chats leave it off
 * (owner, 2026-12-06).
 */
describe('BottomNav collapsed FAB', () => {
  const nav = read('src/components/Navigation.tsx');
  const app = read('src/App.tsx');
  const bottom = () => nav.slice(nav.indexOf('export function BottomNav'));

  it('starts collapsed with a bottom-left open control and expands the pill', () => {
    expect(nav).toContain('const [expanded, setExpanded] = useState(false);');
    expect(nav).toContain("t('footerNavOpen')");
    expect(nav).toContain("t('footerNavClose')");
    expect(nav).toContain('absolute bottom-0 left-3');
    expect(nav).toContain('ui-control h-11 w-11');
    expect(nav).toContain('setExpanded(true)');
    expect(nav).toContain('ui-glass-float ui-glass-float--liquid h-[44px]');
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
    expect(app).toContain("isConversationChat ? 'hidden' : 'block'");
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

