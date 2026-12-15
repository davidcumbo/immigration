import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock (2026-12-05, widened 2026-12-09): vertical scrollports and cards
 * must never pan sideways. Intentional horizontal rails keep pan-x.
 */
describe('platform horizontal pan lock', () => {
  it('surface.css locks every Tailwind vertical scrollport and card-like shell', () => {
    const css = readSource('src/components/ui/surface.css');
    expect(css).toMatch(/\[class\*="overflow-y-auto"\]/);
    expect(css).toMatch(/\[class\*="overflow-y-scroll"\]/);
    expect(css).toMatch(/\[class~="overflow-auto"\]/);
    expect(css).toMatch(/overflow-x:\s*clip/);
    expect(css).toMatch(/touch-action:\s*pan-y/);
    expect(css).toMatch(/overscroll-behavior-x:\s*none/);
    expect(css).toMatch(/\.suggestion-card:not\(\.suggestion-card--rail\)/);
    expect(css).toMatch(/\.journey-panel/);
    expect(css).toMatch(/\.cc-panel/);
    expect(css).toMatch(/\.contact-profile-card/);
    expect(css).toMatch(/\.dash-card/);
    expect(css).toMatch(/\[class\*="snap-x"\]/);
    expect(css).toMatch(/touch-action:\s*pan-x pan-y/);
    // Rail cards must keep pan-x — pan-y alone on .suggestion-card blocked swipes.
    expect(css).toMatch(/body \.suggestion-rail,[\s\S]*?body \.suggestion-card--rail \{[\s\S]*?touch-action:\s*pan-x pan-y/);
    expect(css).toMatch(/Do NOT put overflow-x:clip on \.contact-profile-identity/);
  });

  it('Business and Ads mirror the vertical scrollport lock', () => {
    for (const file of ['src/business/business.css', 'src/ads/ads.css']) {
      const css = readSource(file);
      expect(css).toMatch(/\[class\*="overflow-y-auto"\]/);
      expect(css).toMatch(/overflow-x:\s*clip/);
      expect(css).toMatch(/touch-action:\s*pan-y/);
      expect(css).toMatch(/\[class\*="snap-x"\]/);
    }
  });

  it('pure-CSS vertical scrollports clip horizontal pan', () => {
    const sites: Array<{ file: string; needle: RegExp }> = [
      { file: 'src/pages/messagesIos.css', needle: /\.imsg-scroll \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/pages/messagesIos.css', needle: /\.imsg-messages \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/pages/countryDetail.css', needle: /overflow-y:\s*auto;\s*overflow-x:\s*clip/ },
      { file: 'src/components/menu/control-center.css', needle: /overflow-y:\s*auto;\s*overflow-x:\s*clip/ },
      { file: 'src/pages/profileEdit.css', needle: /overflow-y:\s*auto;\s*overflow-x:\s*clip/ },
      { file: 'src/pages/contentPages.css', needle: /\.content-chat-log \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/components/relocation/relocation.css', needle: /\.reloc-chat \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/business/panfilo/panfilo.css', needle: /\.biz-panfilo-scroll \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/dashboard/dashboard.css', needle: /\.dash-sidebar \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/dashboard/dashboard.css', needle: /\.dash-chat-body \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/dashboard/hub-agenda.css', needle: /\.hubd-drawer-body \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/components/contactProfile.css', needle: /\.contact-profile-visit-proof--expanded \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/components/story/storyEditor.css', needle: /\.story-ed-poll \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/components/legal/legal.css', needle: /\.lp-toc \{[\s\S]*?overflow-x:\s*clip/ },
      { file: 'src/pages/topicChatSkin.css', needle: /\.topic-skin \{[\s\S]*?overflow-x:\s*clip/ },
    ];
    for (const { file, needle } of sites) {
      expect(readSource(file), file).toMatch(needle);
    }
  });

  it('keeps Create Post / liquid-dialog card lock from 2026-12-05', () => {
    const css = readSource('src/components/ui/surface.css');
    expect(css).toMatch(/body \.fixed\.inset-0:has\(\.ui-liquid-dialog\)[\s\S]*?touch-action:\s*pan-y/);
    expect(css).toMatch(/body \.ui-card,[\s\S]*?touch-action:\s*pan-y/);
  });
});
