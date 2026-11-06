// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import pt from '../../lib/i18n/locales/pt';
import en from '../../lib/i18n/locales/en';
import es from '../../lib/i18n/locales/es';
import fr from '../../lib/i18n/locales/fr';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { HIMMIH_PRODUCTS, HimmihProduct, type HimmihProductId } from './HimmihProducts';

const IDS = Object.keys(HIMMIH_PRODUCTS) as HimmihProductId[];
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let where = '';
function Probe() {
  where = useLocation().pathname;
  return null;
}
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Settings › Também da HIMMIH: a page for each product', () => {
  it.each(IDS)('%s: its name, what it is, what it does, and Continue to it', (id) => {
    const product = HIMMIH_PRODUCTS[id];
    act(() => root.render(<MemoryRouter initialEntries={['/settings']}><HimmihProduct id={id} /><Probe /></MemoryRouter>));
    expect(host.querySelector('h2')?.textContent).toBe(product.name);
    expect(host.textContent).toContain(`${product.prefix}Lead`);
    expect(host.querySelectorAll('.ui-list-row')).toHaveLength(product.features.length);
    const go = host.querySelector('button.product-continue') as HTMLButtonElement;
    expect(go.textContent).toContain(`${product.prefix}Cta`);
    // On a phone a pill with an icon shrinks to the icon (surface.css): its words are the point here.
    expect(go.classList).toContain('ui-pill--keep-label');
    act(() => go.click());
    expect(where).toBe(product.to);
  });

  it('every line of every product page exists in the four languages', () => {
    const missing: string[] = [];
    for (const id of IDS) {
      const { prefix, features } = HIMMIH_PRODUCTS[id];
      const keys = [`${prefix}Name`, `${prefix}Lead`, `${prefix}Cta`, ...features.flatMap((_, i) => [`${prefix}F${i + 1}Title`, `${prefix}F${i + 1}Body`])];
      for (const [lang, dict] of Object.entries({ pt, en, es, fr })) {
        for (const key of keys) if (typeof (dict as Record<string, unknown>)[key] !== 'string') missing.push(`${lang}:${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('says nothing about paying: the native app never points at a purchase', () => {
    const words = /pag|pay|stripe|cartão|card|crédit|credit|preço|price|€|\$/i;
    const offending: string[] = [];
    for (const id of IDS) {
      const { prefix } = HIMMIH_PRODUCTS[id];
      for (const [key, value] of Object.entries(pt as Record<string, string>)) if (key.startsWith(prefix) && words.test(value)) offending.push(`${key}: ${value}`);
    }
    expect(offending).toEqual([]);
  });
});
