import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('notification row', () => {
  // The owner, 2026-10-24: "o botão de apagar deve ficar abaixo do avatar da notificação".
  it('puts the delete button under the avatar, in the avatar column', () => {
    const page = readSource('src/pages/NotificationsPage.tsx');
    const column = page.slice(page.indexOf('<div className="flex shrink-0 flex-col items-center gap-1">'));
    const avatar = column.indexOf('<Icon size={24}');
    const remove = column.indexOf('aria-label={removeLabel}');
    const text = column.indexOf('min-w-0 flex-1 self-center');
    expect(avatar).toBeGreaterThan(0);
    expect(remove).toBeGreaterThan(avatar);
    expect(text).toBeGreaterThan(remove);
    expect(page.match(/aria-label=\{removeLabel\}/g)).toHaveLength(1);
  });

  // Owner 2026-12-04 / 2026-12-05: no chevron; long copy clamps at 4 lines with Expandir.
  it('has no row chevron, clamps at four lines, and expands in place', () => {
    const page = readSource('src/pages/NotificationsPage.tsx');
    expect(page).not.toMatch(/ChevronRight/);
    expect(page).toMatch(/line-clamp-4/);
    expect(page).toMatch(/expand: 'Expandir'/);
    expect(page).toMatch(/collapse: 'Recolher'/);
    expect(page).toMatch(/setExpanded/);
  });

  // Owner 2026-12-05: row click still opens link_path; Expandir must not steal that navigation.
  it('keeps row navigation on click and stops it only on Expandir', () => {
    const page = readSource('src/pages/NotificationsPage.tsx');
    expect(page).toMatch(/onOpen=\{\(\) => item\.link_path && navigate\(item\.link_path\)\}/);
    expect(page).toMatch(/onClick=\{onOpen\}/);
    const expandHandler = page.slice(page.indexOf('expandLabel'));
    expect(expandHandler).toMatch(/event\.stopPropagation\(\)/);
    expect(expandHandler).toMatch(/setExpanded/);
  });
});
