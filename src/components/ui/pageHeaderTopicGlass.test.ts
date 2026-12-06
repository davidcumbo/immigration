import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/**
 * Page headers (except Feed / Profile / Group) use the topic-chat HEADER glass
 * from one shared definition — no parallel frost formula that can drift
 * (owner, 2026-12-06).
 */
describe('page headers use topic-chat header glass', () => {
  const surface = read('src/components/ui/surface.css');
  const topic = read('src/pages/topicChatSkin.css');
  const org = read('src/components/organization/organization.css');

  it('defines frost once on `.ui-bar`; topic header only retargets the base colour', () => {
    const barBlock = surface.slice(surface.indexOf('.ui-bar {'), surface.indexOf('.ui-bar-side {'));
    expect(barBlock).toContain('--ui-bar-frost-base: var(--color-background);');
    expect(barBlock).toContain('--ui-bar-frost-mix: 35%;');
    expect(barBlock).toContain('--ui-bar-frost-solid: 88%;');
    expect(barBlock).toContain('--ui-bar-frost-blur: blur(3px);');
    expect(barBlock).toContain(
      'background: color-mix(in srgb, var(--ui-bar-frost-base) var(--ui-bar-frost-mix), transparent);',
    );
    expect(barBlock).toContain('backdrop-filter: var(--ui-bar-frost-blur);');
    expect(barBlock).not.toContain('var(--ui-glass-bar)');
    expect(barBlock).toContain('group-bar');

    // Topic chat does not restate mix/blur — only the frost base (topic colour).
    expect(topic).toContain('--ui-bar-frost-base: var(--topic-bg);');
    expect(topic).not.toContain('color-mix(in srgb, var(--topic-bg)');
    expect(topic).not.toContain('blur(3px)');
  });

  it('page title uses foreground ink (every look); group cover title stays exempt', () => {
    expect(surface).toContain(
      ':is(#root, body) .ui-bar:not(.group-bar) :is(h1, .ui-bar-title) {\n  color: var(--color-foreground);\n}',
    );
    expect(topic).toContain('.group-bar:not(.org-bar--quiet) :is(h1, .ui-bar-title) { color: #fff; opacity: 1; }');
    expect(topic).toContain('.topic-skin header.ui-bar h1 {\n  color: var(--color-foreground);\n}');
  });

  it('org/market right controls are individual glass circles (topic header), not one shared capsule', () => {
    expect(org).toContain('body .ui-bar.market-bar.org-bar:not(.group-bar) > .ui-bar-side:last-child');
    expect(org).toContain('background: transparent');
    expect(org).toContain('background: var(--ui-glass-bg)');
    expect(org).toContain('blur(28px) saturate(1.8)');
    // Old phone capsule (shared dark card under buttons) must stay gone.
    expect(org).not.toMatch(
      /@media \(max-width: 639px\) \{\s*body \.ui-bar\.market-bar\.org-bar > \.ui-bar-side:last-child \{\s*gap: 0;/,
    );
    // Topic header no longer duplicates the control glass — org bar rules apply.
    expect(topic).not.toContain('body .topic-skin header.ui-bar.market-bar.org-bar > .ui-bar-side:last-child');
  });

  it('Feed and Profile keep their own chrome (not `.ui-bar` frost)', () => {
    const nav = read('src/components/Navigation.tsx');
    const profile = read('src/components/contactProfile.css');
    expect(surface).toContain('body .site-navbar {\n  background: var(--ui-glass-bar);');
    expect(nav).toContain('site-navbar');
    expect(profile).toContain('.contact-profile-toolbar');
    expect(topic).toContain('body .ui-bar.org-bar.group-bar');
  });

  it('Messages inbox bar keeps topic glass controls (no opaque surface fill)', () => {
    const messages = read('src/pages/messagesIos.css');
    expect(messages).toContain('.imsg .imsg-uibar {');
    expect(messages).not.toContain('.imsg .imsg-uibar .ui-control { background: var(--color-surface-2); }');
  });
});

