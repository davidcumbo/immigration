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

  // Owner 2026-12-04: no chevron on the row; long copy ellipsises.
  it('has no row chevron and clamps long notification text', () => {
    const page = readSource('src/pages/NotificationsPage.tsx');
    expect(page).not.toMatch(/ChevronRight/);
    expect(page).toMatch(/line-clamp-2/);
  });
});
