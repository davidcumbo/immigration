import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Every single-line form field matches the search page's filled lupa
 * (SearchField variant="filled": 38px tall, full capsule). Panfilo.ai's
 * composer is deliberately excluded. Shared file loads on HIMMIH, Business and Ads.
 */
describe('platform input pill lock', () => {
  const pill = readSource('src/components/ui/inputPill.css');
  const surface = readSource('src/components/ui/surface.css');
  const business = readSource('src/business/business.css');
  const ads = readSource('src/ads/ads.css');
  const panfilo = readSource('src/panfiloChat/panfiloChat.css');
  const field = readSource('src/components/ui/PageFilters.tsx');

  it('declares the canonical height and capsule once, and every host imports it', () => {
    expect(pill).toMatch(/--ui-input-height:\s*38px;/);
    expect(pill).toMatch(/--ui-input-radius:\s*999px;/);
    expect(surface).toContain("@import './inputPill.css'");
    expect(business).toContain('@import "../components/ui/inputPill.css"');
    expect(ads).toContain('@import "../components/ui/inputPill.css"');
  });

  it('locks single-line inputs and selects to that pill, and textareas to the same curve', () => {
    expect(pill).toContain('select:not([multiple])');
    expect(pill).toMatch(/height:\s*var\(--ui-input-height,\s*38px\)\s*!important;/);
    expect(pill).toMatch(/border-radius:\s*var\(--ui-input-radius,\s*999px\)\s*!important;/);
    expect(pill).toContain('textarea:not(.pf-composer-field):not(.notes-slides-title):not(.notes-compose-field)');
    expect(pill).not.toContain(':not(.chat-message-input)');
    expect(pill).not.toContain(':not(.topic-search-input)');
  });

  it('leaves Panfilo.ai composer and the feed post comment out — topics/messages still follow the pill', () => {
    expect(pill).toContain(':not(.pf-composer-field)');
    expect(pill).toContain(':not(.group-content-comment)');
    expect(panfilo).toMatch(/\.pf-composer-field\s*\{/);
    expect(panfilo).toContain('border-radius: 0');
    const topic = readSource('src/pages/topicChatSkin.css');
    const messages = readSource('src/pages/messagesIos.css');
    expect(topic).toContain('min-height: var(--ui-input-height, 38px)');
    expect(topic).toContain('border-radius: var(--ui-input-radius, 999px)');
    expect(messages).toContain('min-height: var(--ui-input-height, 38px)');
    expect(messages).toMatch(/\.imsg-field \{[^}]*border-radius:\s*var\(--ui-input-radius,\s*999px\)/s);
    expect(messages).toMatch(/\.imsg-search \{[^}]*height:\s*var\(--ui-input-height,\s*38px\)/s);
    // Feed card comment stays tucked under the post face (not a search capsule).
    expect(surface).toMatch(
      /input\.group-content-comment \{[^}]*border-radius:\s*0 0 var\(--ui-radius\) var\(--ui-radius\)\s*!important;/s,
    );
  });

  it('keeps the search filled field on the same 38px capsule', () => {
    expect(field).toContain("filled && 'ui-search-filled h-[38px] rounded-full border-0 hover:border-0 focus:border-0 focus:ring-0'");
    expect(field).toContain("'h-[38px] w-full rounded-full border border-border");
  });
});
