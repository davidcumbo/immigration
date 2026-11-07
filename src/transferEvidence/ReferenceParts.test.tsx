// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReferenceLegend, ReferenceParts, referenceParts, type ReferenceWords } from './ReferenceParts';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const WORDS: ReferenceWords = {
  prefix: 'Prefixo', code: 'Código', name: 'Nome', time: 'Data e hora', place: 'Localização',
  prefixTitle: 'Produto (prefixo)', codeTitle: 'Código único', nameTitle: 'Nome completo', timeTitle: 'Data e hora (UTC)', placeTitle: 'Localização ~10 m',
};
let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const parts = () => [...host.querySelectorAll('[data-testid="reference-parts"] > span > span:last-child')].map((s) => [s.className, s.textContent, s.getAttribute('title')]);

describe('ReferenceParts', () => {
  it('colours each part of a new-form reference and keeps the whole string selectable as one', () => {
    const reference = 'HK-7F3K2Q-MARIA-SANTOS-20261106153045S088383E0132344';
    act(() => root.render(<ReferenceParts reference={reference} words={WORDS} />));
    expect(host.textContent).toBe(reference);
    expect(parts()).toEqual([
      ['te-ref-prefix', 'HK', 'Produto (prefixo)'],
      ['te-ref-code', '7F3K2Q', 'Código único'],
      ['te-ref-name', 'MARIA-SANTOS', 'Nome completo'],
      ['te-ref-time', '20261106153045', 'Data e hora (UTC)'],
      ['te-ref-place', 'S088383E0132344', 'Localização ~10 m'],
    ]);
  });

  it('colours the parts an old-form reference has, in its own order', () => {
    expect(referenceParts('HK-MARIA-SANTOS-7F3K2Q')).toEqual([
      { kind: 'prefix', text: 'HK' }, { kind: 'name', text: 'MARIA-SANTOS' }, { kind: 'code', text: '7F3K2Q' },
    ]);
    expect(referenceParts('HP-4F9A20C1')).toEqual([{ kind: 'prefix', text: 'HP' }, { kind: 'code', text: '4F9A20C1' }]);
    expect(referenceParts('HT-0A1B2C-20261106080102')).toEqual([{ kind: 'prefix', text: 'HT' }, { kind: 'code', text: '0A1B2C' }, { kind: 'time', text: '20261106080102' }]);
    act(() => root.render(<ReferenceParts reference="HK-MARIA-SANTOS-7F3K2Q" words={WORDS} />));
    expect(host.textContent).toBe('HK-MARIA-SANTOS-7F3K2Q');
    expect(parts().map((p) => p[0])).toEqual(['te-ref-prefix', 'te-ref-name', 'te-ref-code']);
  });

  it('shows what is not a reference plain, and the legend names every part in its colour', () => {
    act(() => root.render(<><ReferenceParts reference="not a reference" words={WORDS} /><ReferenceLegend words={WORDS} /></>));
    expect(host.querySelector('[data-testid="reference-parts"]')).toBeNull();
    expect(host.textContent).toContain('not a reference');
    const legend = host.querySelector('[data-testid="reference-legend"]')!;
    expect(legend.textContent).toBe('Prefixo · Código · Nome · Data e hora · Localização');
    expect([...legend.querySelectorAll('[title]')].map((s) => s.className)).toEqual(['te-ref-prefix', 'te-ref-code', 'te-ref-name', 'te-ref-time', 'te-ref-place']);
  });
});
