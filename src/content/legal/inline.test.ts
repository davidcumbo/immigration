import { describe, expect, it } from 'vitest';
import { CONTACT_ADDRESSES } from './entity';
import { INTERNAL_LINK_PATHS, findInvalidInline, parseInline, plainText } from './inline';

describe('parseInline', () => {
  it('reads bold marks, internal links and the site contact addresses', () => {
    expect(parseInline('A **bold** word, a [page](/privacy), a [section](/privacy#sharing) and [us](mailto:legal@immigration7.com).')).toEqual([
      { kind: 'text', text: 'A ' },
      { kind: 'strong', text: 'bold' },
      { kind: 'text', text: ' word, a ' },
      { kind: 'link', label: 'page', to: '/privacy' },
      { kind: 'text', text: ', a ' },
      { kind: 'link', label: 'section', to: '/privacy#sharing' },
      { kind: 'text', text: ' and ' },
      { kind: 'mail', label: 'us', address: 'legal@immigration7.com' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('turns every target that is not on the list into plain words — never into a link', () => {
    const hostile = [
      '[x](javascript:alert(1))',
      '[x](data:text/html;base64,PHNjcmlwdD4=)',
      '[x](https://evil.example/)',
      '[x](//evil.example/)',
      '[x](/admin)',
      '[x](/privacy#bad fragment)',
      '[x](/privacy#UPPER)',
      '[x](mailto:someone@else.example)',
      '[x](mailto:legal@immigration7.com?subject=hi)',
      '[x](tel:+351000000000)',
    ];
    for (const source of hostile) {
      const tokens = parseInline(source);
      expect(tokens.some((token) => token.kind === 'link' || token.kind === 'mail'), source).toBe(false);
    }
    expect(parseInline('[click here](https://evil.example/)')).toEqual([{ kind: 'text', text: 'click here' }]);
  });

  it('never produces markup: tags in a string stay text for the renderer to escape', () => {
    expect(parseInline('<img src=x onerror=alert(1)> **b**')).toEqual([
      { kind: 'text', text: '<img src=x onerror=alert(1)> ' },
      { kind: 'strong', text: 'b' },
    ]);
  });

  it('accepts exactly the listed internal paths, with or without a fragment', () => {
    for (const path of INTERNAL_LINK_PATHS) {
      expect(parseInline(`[l](${path})`)).toEqual([{ kind: 'link', label: 'l', to: path }]);
      expect(parseInline(`[l](${path}#top-1)`)).toEqual([{ kind: 'link', label: 'l', to: `${path}#top-1` }]);
    }
  });

  it('accepts every contact address and nothing that merely resembles one', () => {
    for (const address of Object.values(CONTACT_ADDRESSES)) {
      expect(parseInline(`[m](mailto:${address})`)).toEqual([{ kind: 'mail', label: 'm', address }]);
    }
    expect(parseInline('[m](mailto:Legal@immigration7.com)')).toEqual([{ kind: 'text', text: 'm' }]);
  });
});

describe('plainText', () => {
  it('drops the marks and keeps the words', () => {
    expect(plainText('Read the **Terms** in [full](/terms) or [write](mailto:legal@immigration7.com).')).toBe('Read the Terms in full or write.');
  });
});

describe('findInvalidInline', () => {
  it('finds nothing in sound content', () => {
    expect(findInvalidInline('A **bold** [link](/about) [mail](mailto:support@immigration7.com).')).toEqual([]);
  });

  it('names the targets that would degrade, and unbalanced marks', () => {
    expect(findInvalidInline('[a](/nope) and [b](https://x.example)')).toEqual(['/nope', 'https://x.example']);
    expect(findInvalidInline('half **bold')).toContain('unbalanced **');
    expect(findInvalidInline('half [bracket')).toContain('unbalanced []');
  });
});
