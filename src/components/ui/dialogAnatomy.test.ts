import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

// The owner, 2026-10-02: modals "mais profissionais, mais transparentes, mais responsivos para
// telemóveis muito pequenos, com botões pequenos — todos devem seguir o atual design". These pin
// the dialog anatomy in surface.css that does it for every `ui-liquid-dialog` at once.
const surface = readSource('src/components/ui/surface.css');

describe('dialog anatomy', () => {
  it('dims the page behind a dialog with one scrim, light enough for the glass to show it', () => {
    expect(surface).toContain('--lg-scrim: rgba(0, 0, 0, 0.6);');
    expect(surface).toContain('--lg-scrim: rgba(226, 226, 232, 0.5);');
    // Both shapes a dialog's backdrop takes: a scrim beside the panel, or the overlay holding it.
    expect(surface).toContain('body :is(.absolute, .fixed).inset-0:has(~ .ui-liquid-dialog) {');
    expect(surface).toContain('body .fixed.inset-0:not([class*="pointer-events-none"]):has(> .ui-liquid-dialog)');
  });

  it('keeps a centred dialog off the edges of a small phone and reachable when tall', () => {
    expect(surface).toMatch(/@media \(max-width: 639px\) \{\s*body \.fixed\.inset-0:has\(> \.ui-liquid-dialog:not\(\.ui-liquid-dialog--sheet\):not\(\.ui-liquid-dialog--drawer\)\) \{ padding: 12px; \}/);
    expect(surface).toContain('max-height: calc(100dvh - 24px);');
    expect(surface).toMatch(/body \.ui-liquid-dialog:not\(:has\(\[class\*="overflow-y-auto"\][^)]*\)\) \{\s*overflow-y: auto;/);
  });

  it('gives every control in a dialog the small 34px size', () => {
    expect(surface).toContain(':is(#root, body) .ui-liquid-dialog .ui-control { width: 34px; height: 34px; }');
    expect(surface).toContain(':is(#root, body) .ui-liquid-dialog .ui-pill { height: 34px;');
    expect(surface).toMatch(/:is\(#root, body\) \.ui-dialog-foot > :is\(button, a\) \{\s*min-height: 34px;/);
    expect(surface).toMatch(/\.ui-liquid-dialog :where\(button, a\[class\*="bg-"\]\)[^{]*\{\s*min-height: 34px;\s*padding: 7px 14px;\s*border-radius: 999px;/);
  });

  it('paints fields as discs from inside the base layer, where index.css paints them black', () => {
    expect(surface).toMatch(/@layer base \{\s*:is\(#root, body\) \.ui-liquid-dialog :is\(input[^{]*\{\s*background-color: var\(--lg-disc\) !important;/);
  });

  it('leaves content a dialog only shows (ui-embed) in its own design', () => {
    const embedOptOuts = surface.match(/:not\(\.ui-embed, \.ui-embed \*\)/g) ?? [];
    expect(embedOptOuts.length).toBeGreaterThanOrEqual(15);
    expect(readSource('src/components/BusinessPage.tsx')).toContain('ui-embed overflow-y-auto');
    expect(readSource('src/components/JourneyShareModal.tsx')).toContain('ui-embed relative bg-background');
  });

  it('uses no red or amber inside the dialogs it cleaned up (AGENTS.md)', () => {
    for (const file of [
      'src/components/TurismoStories.tsx',
      'src/components/JourneyShareModal.tsx',
      'src/components/spatial/CreatePinModal.tsx',
    ]) {
      expect(readSource(file)).not.toMatch(/\b(?:bg|text|border|ring|hover:bg)-(?:red|amber)-\d/);
    }
    // These two pages keep colours of their own elsewhere; their dialogs are what changed.
    expect(readSource('src/components/AdminLeadershipCountryDetail.tsx')).toContain('flex-1 py-4 bg-cta hover:opacity-90 text-cta-foreground');
    expect(readSource('src/components/AdminUserDetail.tsx')).toContain('border-danger/50 focus:border-danger');
    expect(readSource('src/components/StoryLightbox.tsx')).not.toContain('bg-danger text-white');
  });

  it('draws the hand-made sheet heads as the platform sheet head', () => {
    for (const file of [
      'src/components/CompanionsListSheet.tsx',
      'src/components/UserActionMenu.tsx',
      'src/components/ui/PageFilters.tsx',
      'src/components/StoryLightbox.tsx',
    ]) {
      const source = readSource(file);
      expect(source).toContain('ui-sheet-head');
      expect(source).not.toContain('mx-auto mb-3 h-1 w-10 rounded-full');
    }
  });
});
