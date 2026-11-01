// @vitest-environment jsdom
import React, { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CityPicker, type CityChoice } from './CityPicker';
import { __resetCityCacheForTest } from '../../lib/geo/cities';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** The REAL generated city files, served the way Cloudflare will. */
const fetchMock = vi.fn(async (url: string) => {
  const file = path.join(process.cwd(), 'public', String(url));
  if (!fs.existsSync(file)) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
});

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let changes: CityChoice[];

function render(countryCode: string, value: CityChoice = { id: '', text: '' }) {
  act(() => {
    root.render(React.createElement(CityPicker, {
      label: 'Cidade Atual', countryCode, value, language: 'pt',
      onChange: (next: CityChoice) => { changes.push(next); },
    }));
  });
}
const input = () => host.querySelector('input') as HTMLInputElement;
async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
function type(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input(), text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const options = () => [...host.querySelectorAll('[role="option"]')].map((node) => node.textContent ?? '');

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  __resetCityCacheForTest();
  changes = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('CityPicker', () => {
  it('downloads nothing until the field is focused, then only that country', async () => {
    render('PT');
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => { input().focus(); });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/geo/v1/cities/PT.json');
  });

  it('offers the country\'s cities as the person types, and chooses one by its id', async () => {
    render('PT');
    act(() => { input().focus(); });
    await settle();
    type('lisb');
    await settle();
    expect(options()[0]).toContain('Lisboa');
    act(() => { (host.querySelector('[role="option"]') as HTMLElement).click(); });
    expect(changes.at(-1)).toEqual({ id: '2267057', text: 'Lisboa' });
  });

  it('with `suggest`, fetches the country as soon as it is chosen and lists its biggest cities on focus, before anything is typed', async () => {
    act(() => {
      root.render(React.createElement(CityPicker, {
        label: 'Cidade', countryCode: 'PT', value: { id: '', text: '' }, language: 'pt', suggest: true,
        onChange: (next: CityChoice) => { changes.push(next); },
      }));
    });
    await settle();
    expect(fetchMock).toHaveBeenCalledWith('/geo/v1/cities/PT.json');
    act(() => { input().focus(); });
    await settle();
    expect(options()[0]).toContain('Lisboa');
    expect(options().some((text) => text.includes('Porto'))).toBe(true);
    // Nothing typed: no "my city is not in the list" row yet, and the credit line stays.
    expect(options().some((text) => text.includes('geoCityNotListed'))).toBe(false);
    expect(host.textContent).toContain('geoCitiesCredit');
    act(() => (host.querySelector('[role="option"]') as HTMLElement).click());
    expect(changes.at(-1)).toEqual({ id: '2267057', text: 'Lisboa' });
    // Typing brings the not-listed row back.
    type('Xyzzy');
    await settle();
    expect(options().some((text) => text.includes('geoCityNotListed'))).toBe(true);
  });

  it('without `suggest`, still lists nothing until something is typed (the profile editor)', async () => {
    render('PT');
    act(() => { input().focus(); });
    await settle();
    expect(options()).toEqual([]);
  });

  it('keeps a place outside the list as text, with no id', async () => {
    render('PT');
    act(() => { input().focus(); });
    await settle();
    type('Aldeia do Meio');
    await settle();
    const notListed = [...host.querySelectorAll('[role="option"]')].at(-1) as HTMLElement;
    expect(notListed.textContent).toContain('geoCityNotListed');
    act(() => { notListed.click(); });
    expect(changes.at(-1)).toEqual({ id: '', text: 'Aldeia do Meio' });
  });

  it('never offers a city of another country: Luanda is not a Portuguese city', async () => {
    render('PT');
    act(() => { input().focus(); });
    await settle();
    type('Luanda');
    await settle();
    expect(options().some((text) => text.startsWith('Luanda'))).toBe(false);
  });

  it('credits GeoNames under the list (CC BY 4.0), as a line that is not an option', async () => {
    render('PT');
    act(() => { input().focus(); });
    await settle();
    type('lisb');
    await settle();
    const credit = [...host.querySelectorAll('[role="listbox"] > li')].at(-1) as HTMLElement;
    expect(credit.textContent).toBe('geoCitiesCredit');
    expect(credit.getAttribute('role')).toBe('presentation');
    expect(options().some((text) => text.includes('geoCitiesCredit'))).toBe(false);
  });

  it('stays disabled until there is a country', () => {
    render('');
    expect(input().disabled).toBe(true);
    expect(input().placeholder).toBe('geoChooseCountryFirst');
  });

  it('is a combobox a screen reader can follow', async () => {
    render('PT');
    act(() => { input().focus(); });
    await settle();
    type('por');
    await settle();
    expect(input().getAttribute('role')).toBe('combobox');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    const listbox = host.querySelector('[role="listbox"]');
    expect(listbox?.id).toBe(input().getAttribute('aria-controls'));
    expect(input().getAttribute('aria-activedescendant')).toBe(host.querySelector('[role="option"]')?.id);
  });
});
