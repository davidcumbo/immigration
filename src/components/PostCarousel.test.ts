import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostCarousel } from './PostCarousel';

function renderCarousel(indicatorText?: React.ReactNode) {
  const children = [
    React.createElement('div', { key: 'first' }, 'First'),
    React.createElement('div', { key: 'second' }, 'Second'),
  ];

  return renderToStaticMarkup(React.createElement(PostCarousel, {
    showIndicator: true,
    indicatorText,
    children,
  }));
}

describe('PostCarousel indicator', () => {
  it('replaces the visible counter with caller-provided text', () => {
    const markup = renderCarousel('CLICK!');

    expect(markup).toContain('CLICK!');
    expect(markup).not.toMatch(/>1\/2<\/span>/);
    expect(markup).toContain('aria-label="1 / 2"');
    expect(markup).toContain('aria-label="2 / 2"');
  });

  it('keeps the numeric counter as the default for other callers', () => {
    expect(renderCarousel()).toMatch(/>1\/2<\/span>/);
  });
});

describe('the post card in the feed has no bar across its top', () => {
  it('does not ask the carousel for the thin progress bar (the owner, 2026-10-30)', async () => {
    const { readSource } = await import('../test/readSource');
    const card = readSource('src/components/PostCard.tsx');
    expect(card).toContain('showIndicator={false}');
    expect(card).not.toContain('showProgress');
  });

  it('the carousel still draws the bar only where a caller asks for it', () => {
    const render = (showProgress: boolean) => renderToStaticMarkup(React.createElement(PostCarousel, {
      showProgress,
      children: [React.createElement('div', { key: 'a' }, 'A'), React.createElement('div', { key: 'b' }, 'B')],
    }));
    expect(render(false)).not.toContain('h-0.5');
    expect(render(true)).toContain('h-0.5');
  });
});
