// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CountryFlag } from './CountryFlag';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
function render(code: string, emoji = '🇵🇹') {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(CountryFlag, { code, emoji })));
  return host;
}
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; });

describe('CountryFlag', () => {
  it('is the real flag: one small image, sharper on a denser screen', () => {
    const img = render('PT').querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://flagcdn.com/w40/pt.png');
    expect(img.getAttribute('srcset')).toBe('https://flagcdn.com/w80/pt.png 2x');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('alt')).toBe('');
  });

  it('gives way to the emoji when the image cannot be fetched — never a broken image', () => {
    const host = render('PT');
    act(() => { host.querySelector('img')!.dispatchEvent(new Event('error')); });
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toBe('🇵🇹');
  });

  it('asks for nothing for a code that is not a country', () => {
    const host = render('../x', '🌍');
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toBe('🌍');
  });
});
