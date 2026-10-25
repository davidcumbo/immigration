import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChatMarkdown } from './ChatMarkdown';

const components = {};

describe('ChatMarkdown: what Panfilo.ai writes, drawn without images', () => {
  it('draws no image however it is written — an image would load an address the model wrote', () => {
    for (const answer of [
      '![o teu nome](https://x.supabase.co/a.png?d=Ana)',
      '![x](https://x.example/a.png "título")',
      '![x][ref]\n\n[ref]: https://x.example/a.png',
      '!![x](https://x.example/a.png)',
      '[![x](https://x.example/a.png)](https://x.example)',
    ]) {
      expect(renderToStaticMarkup(<ChatMarkdown components={components}>{answer}</ChatMarkdown>)).not.toContain('<img');
    }
  });

  it('still draws the text, emphasis and links around it', () => {
    const html = renderToStaticMarkup(<ChatMarkdown components={components}>{'O **prazo** é *amanhã*: vê [Empregos](/jobs).'}</ChatMarkdown>);
    expect(html).toContain('<strong>prazo</strong>');
    expect(html).toContain('<em>amanhã</em>');
    expect(html).toContain('href="/jobs"');
  });
});
