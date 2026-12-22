import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Owner lock (2026-12-15): muted lead under a page bar keeps professional air to the
 * first card (~16px). Stacking flex gap + bottom margin (or mb-6 + pt-5) was a tall
 * empty band; mb-2 / −14px read glued.
 */
describe('page lead spacing under the bar', () => {
  it('list pages leave ~16px after a content-intro / ui-page-lead (gap 22 − 6)', () => {
    const css = readSource('src/components/ui/listRows.css');
    expect(css).toMatch(/\.ui-page-lead\s*\{\s*margin:\s*0;/);
    expect(css).toMatch(
      /\.ui-list-page\s*>\s*:is\(\.content-intro,\s*\.ui-page-lead\)\s*\+\s*\*\s*\{\s*margin-top:\s*-6px;/,
    );
    expect(css).not.toMatch(/margin-top:\s*-14px/);
  });

  it('content-intro does not keep a bottom margin that stacks with ui-list-page gap', () => {
    const css = readSource('src/pages/contentPages.css');
    expect(css).toMatch(/\.content-intro\s*\{[\s\S]*?margin:\s*0 4px;/);
    expect(css).not.toMatch(/\.content-intro\s*\{[\s\S]*?margin:\s*0 4px 14px;/);
  });

  it('PageHeader ui-subtitle keeps a middle bottom margin (not 18px, not 8px)', () => {
    const css = readSource('src/components/ui/surface.css');
    expect(css).toMatch(/\.ui-subtitle\s*\{[\s\S]*?margin:\s*-8px 0 12px;/);
    expect(css).not.toMatch(/\.ui-subtitle\s*\{[\s\S]*?margin:\s*-8px 0 18px;/);
    expect(css).not.toMatch(/\.ui-subtitle\s*\{[\s\S]*?margin:\s*-8px 0 8px;/);
  });

  it('list leads mark ui-page-lead with mb-4 (not mb-6, not mb-2)', () => {
    const pages: Array<{ file: string; needle: RegExp }> = [
      { file: 'src/pages/NotificationsPage.tsx', needle: /ui-page-lead[\s\S]*?mb-4[\s\S]*?notificationsSubtitle/ },
      { file: 'src/pages/RelationshipsPage.tsx', needle: /ui-page-lead[\s\S]*?relSubtitle/ },
      { file: 'src/pages/CreditsPage.tsx', needle: /ui-page-lead[\s\S]*?creditsPageSubtitle/ },
      { file: 'src/pages/RegisterBusinessPage.tsx', needle: /ui-page-lead[\s\S]*?specialistIntro/ },
      { file: 'src/pages/VideosPage.tsx', needle: /ui-page-lead mb-4[\s\S]*?shortsGridPageDesc/ },
      { file: 'src/pages/AdDetailPage.tsx', needle: /ui-page-lead mb-4[\s\S]*?adDetailSubtitle/ },
      { file: 'src/pages/MyGroups.tsx', needle: /ui-page-lead mb-4[\s\S]*?groupsJoined/ },
    ];
    for (const { file, needle } of pages) {
      expect(readSource(file), file).toMatch(needle);
      expect(readSource(file), file).not.toMatch(/text-muted-foreground mb-6/);
      expect(readSource(file), file).not.toMatch(/ui-page-lead mb-2/);
    }
  });

  it('Notifications stacks ad + periods with gap-5 and roomier rows', () => {
    const source = readSource('src/pages/NotificationsPage.tsx');
    expect(source).toMatch(/flex flex-col gap-5 px-1 sm:px-4 md:px-0/);
    expect(source).toMatch(/gap-3 px-4 py-5 sm:gap-4/);
    expect(source).toMatch(/flex shrink-0 flex-col items-center gap-2/);
    expect(source).not.toMatch(/section key=\{period\} className="pt-5"/);
  });
});
