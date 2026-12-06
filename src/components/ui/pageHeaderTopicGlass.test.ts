import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/**
 * Page headers (except Feed / Profile / Group) use the topic-chat HEADER glass:
 * light frost under the bar + individual round glass controls — not the opaque
 * black `--ui-glass-bar` strip (owner, 2026-12-06).
 */
describe('page headers use topic-chat header glass', () => {
  const surface = read('src/components/ui/surface.css');
  const topic = read('src/pages/topicChatSkin.css');
  const org = read('src/components/organization/organization.css');

  it('`.ui-bar` frost matches topic-chat header (35% canvas + 3px blur), not black glass-bar', () => {
    const barBlock = surface.slice(surface.indexOf('.ui-bar {'), surface.indexOf('.ui-bar-side {'));
    expect(barBlock).toContain('color-mix(in srgb, var(--color-background) 35%, transparent)');
    expect(barBlock).toContain('blur(3px)');
    expect(barBlock).not.toContain('var(--ui-glass-bar)');
    expect(barBlock).toContain('group-bar');
    // Topic chat still mixes onto the topic colour with the same strength.
    expect(topic).toContain('color-mix(in srgb, var(--topic-bg) 35%, transparent)');
    expect(topic).toContain('blur(3px)');
  });

  it('page title uses foreground ink (every look); group cover title stays exempt', () => {
    expect(surface).toContain(
      ':is(#root, body) .ui-bar:not(.group-bar) :is(h1, .ui-bar-title) {\n  color: var(--color-foreground);\n}',
    );
    expect(topic).toContain('.group-bar:not(.org-bar--quiet) :is(h1, .ui-bar-title) { color: #fff; opacity: 1; }');
  });

  it('org/market right controls are individual glass circles (topic header), not one shared capsule', () => {
    expect(org).toContain('body .ui-bar.market-bar.org-bar:not(.group-bar) > .ui-bar-side:last-child');
    expect(org).toContain('background: transparent');
    expect(org).toContain('background: var(--ui-glass-bg)');
    // Old phone capsule (shared dark card under buttons) must stay gone.
    expect(org).not.toMatch(
      /@media \(max-width: 639px\) \{\s*body \.ui-bar\.market-bar\.org-bar > \.ui-bar-side:last-child \{\s*gap: 0;/,
    );
  });

  it('Feed and Profile keep their own chrome (not `.ui-bar` frost)', () => {
    const nav = read('src/components/Navigation.tsx');
    const profile = read('src/components/contactProfile.css');
    expect(surface).toContain('body .site-navbar {\n  background: var(--ui-glass-bar);');
    expect(nav).toContain('site-navbar');
    expect(profile).toContain('.contact-profile-toolbar');
    expect(topic).toContain('body .ui-bar.org-bar.group-bar');
  });
});
