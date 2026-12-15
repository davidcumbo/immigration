import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Owner lock (2026-12-15): the muted lead under a page bar must sit close to the
 * first card. Stacking flex gap + bottom margin (or mb-6 + pt-5) left a tall empty band.
 */
describe('page lead spacing under the bar', () => {
  it('list pages pull the first card up after a content-intro / ui-page-lead', () => {
    const css = readSource('src/components/ui/listRows.css');
    expect(css).toMatch(/\.ui-page-lead\s*\{\s*margin:\s*0;/);
    expect(css).toMatch(
      /\.ui-list-page\s*>\s*:is\(\.content-intro,\s*\.ui-page-lead\)\s*\+\s*\*\s*\{\s*margin-top:\s*-14px;/,
    );
  });

  it('content-intro does not keep a bottom margin that stacks with ui-list-page gap', () => {
    const css = readSource('src/pages/contentPages.css');
    expect(css).toMatch(/\.content-intro\s*\{[\s\S]*?margin:\s*0 4px;/);
    expect(css).not.toMatch(/\.content-intro\s*\{[\s\S]*?margin:\s*0 4px 14px;/);
  });

  it('PageHeader ui-subtitle keeps a tight bottom margin', () => {
    const css = readSource('src/components/ui/surface.css');
    expect(css).toMatch(/\.ui-subtitle\s*\{[\s\S]*?margin:\s*-8px 0 8px;/);
    expect(css).not.toMatch(/\.ui-subtitle\s*\{[\s\S]*?margin:\s*-8px 0 18px;/);
  });

  it('list leads mark ui-page-lead instead of a tall mb-6', () => {
    const pages: Array<{ file: string; needle: RegExp }> = [
      { file: 'src/pages/NotificationsPage.tsx', needle: /ui-page-lead[\s\S]*?notificationsSubtitle/ },
      { file: 'src/pages/RelationshipsPage.tsx', needle: /ui-page-lead[\s\S]*?relSubtitle/ },
      { file: 'src/pages/CreditsPage.tsx', needle: /ui-page-lead[\s\S]*?creditsPageSubtitle/ },
      { file: 'src/pages/RegisterBusinessPage.tsx', needle: /ui-page-lead[\s\S]*?specialistIntro/ },
      { file: 'src/pages/VideosPage.tsx', needle: /ui-page-lead mb-2[\s\S]*?shortsGridPageDesc/ },
      { file: 'src/pages/AdDetailPage.tsx', needle: /ui-page-lead mb-2[\s\S]*?adDetailSubtitle/ },
      { file: 'src/pages/MyGroups.tsx', needle: /ui-page-lead mb-2[\s\S]*?groupsJoined/ },
    ];
    for (const { file, needle } of pages) {
      expect(readSource(file), file).toMatch(needle);
      expect(readSource(file), file).not.toMatch(/text-muted-foreground mb-6/);
    }
  });
});
